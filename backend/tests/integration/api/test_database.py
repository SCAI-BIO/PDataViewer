import logging
from io import BytesIO
from unittest.mock import AsyncMock
from zipfile import ZipFile

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.api.routers import database
from pdataviewer.api.schemas import UploadType
from pdataviewer.api.tasks import import_tasks
from pdataviewer.database.models import Base, Cohort

IMPORT_ENDPOINT = "/database/import"
DELETE_ENDPOINT = "/database/delete"

METADATA_CSV = (
    b"cohort,participants,healthyControls,prodromalPatients,pdPatients,"
    b"longitudinalPatients,followUpInterval,location,doi,link,color\n"
    b"Study A,2,1,0,1,2,12 months,Germany,10.0000/example,"
    b"https://example.test,#123456\n"
)

CDM_CSV = b"Feature,Study A\nAge,age\n"
BIOMARKER_CSV = b"participantNumber,cohort,measurement,diagnosis\n0,Study A,60,PD\n1,Study A,70,HC\n"
LONGITUDINAL_CSV = b"months,cohort,patientCount,totalPatientCount\n0,Study A,2,2\n12,Study A,1,2\n"
RACE_CSV = b"cohort,race,selected_count,valid_count,unknown_count,missing_count\nStudy A,White,1,2,0,0\n"

EXPECTED_TABLE_COUNTS = {
    "cohorts": 1,
    "concepts": 2,
    "mappings": 1,
    "biomarker_measurements": 2,
    "longitudinal_measurements": 2,
    "race": 1,
    "cohort_race": 1,
}


def make_zip(files: dict[str, bytes]) -> bytes:
    buffer = BytesIO()

    with ZipFile(buffer, "w") as archive:
        for filename, contents in files.items():
            archive.writestr(filename, contents)

    return buffer.getvalue()


async def get_table_counts(engine: AsyncEngine) -> dict[str, int]:
    counts: dict[str, int] = {}

    async with engine.connect() as connection:
        for table in Base.metadata.sorted_tables:
            result = await connection.execute(select(func.count()).select_from(table))
            counts[table.name] = result.scalar_one()

    return counts


async def upload_sample_data(client: AsyncClient) -> None:
    uploads = [
        (UploadType.METADATA, "metadata.csv", METADATA_CSV),
        (UploadType.CDM, "Demographics.csv", CDM_CSV),
        (UploadType.BIOMARKERS, "Age.csv", BIOMARKER_CSV),
        (UploadType.LONGITUDINAL, "Age.csv", LONGITUDINAL_CSV),
        (UploadType.RACE, "race_counts.csv", RACE_CSV),
    ]

    for upload_type, filename, contents in uploads:
        response = await client.post(
            IMPORT_ENDPOINT,
            params={"upload_type": upload_type.value},
            files={"file": (filename, contents, "text/csv")},
        )

        assert response.status_code == 202
        assert response.json() == {"message": f"Import of {upload_type.value} started in the background."}


@pytest_asyncio.fixture
async def seeded_cohort(db_session: AsyncSession) -> None:
    db_session.add(Cohort(name="Study A", color="#123456"))
    await db_session.commit()


@pytest.fixture
def background_task(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    task = AsyncMock(spec=import_tasks.process_import_background)
    monkeypatch.setattr(database, "process_import_background", task)
    return task


async def test_import_data_supports_all_upload_types(
    authenticated_client: AsyncClient, client: AsyncClient, db_engine: AsyncEngine
) -> None:
    await upload_sample_data(authenticated_client)

    assert await get_table_counts(db_engine) == EXPECTED_TABLE_COUNTS

    endpoints = [
        ("/cohorts/", ["Study A"]),
        ("/cdm/variables", ["Age"]),
        ("/cdm/modalities", ["Demographics"]),
        ("/biomarkers/", ["Age"]),
        ("/longitudinal/", ["Age"]),
        ("/races/", ["White"]),
    ]

    for endpoint, expected in endpoints:
        response = await client.get(endpoint)

        assert response.status_code == 200
        assert response.json() == expected

    response = await client.get("/biomarkers/cohorts/Study A/diagnoses/Complete", params={"biomarker": "Age"})

    assert response.status_code == 200
    assert response.json() == [60.0, 70.0]


async def test_import_data_supports_zip_archives(
    authenticated_client: AsyncClient, client: AsyncClient, seeded_cohort: None
) -> None:
    contents = make_zip(
        {
            "first/Age.csv": b"participantNumber,cohort,measurement,diagnosis\n0,Study A,60,PD\n",
            "second/Age.csv": b"participantNumber,cohort,measurement,diagnosis\n1,Study A,70,HC\n",
            "Motor score.csv": (b"participantNumber,cohort,measurement,diagnosis\n0,Study A,10,PD\n1,Study A,20,HC\n"),
            "README.md": b"Documentation",
        }
    )

    response = await authenticated_client.post(
        IMPORT_ENDPOINT,
        params={"upload_type": "biomarkers"},
        files={"file": ("measurements.zip", contents, "application/zip")},
    )

    assert response.status_code == 202
    assert response.json() == {"message": "Import of biomarkers started in the background."}

    response = await client.get("/biomarkers/")

    assert response.status_code == 200
    assert response.json() == ["Age", "Motor score"]

    response = await client.get("/biomarkers/cohorts/Study A/diagnoses/Complete", params={"biomarker": "Motor score"})

    assert response.status_code == 200
    assert response.json() == [10.0, 20.0]

    response = await client.get("/biomarkers/cohorts/Study A/diagnoses/Complete", params={"biomarker": "Age"})
    assert response.status_code == 200
    assert response.json() == [60.0, 70.0]


@pytest.mark.parametrize(
    ("filename", "contents", "message"),
    [
        (" ", METADATA_CSV, "No filename was provided."),
        ("metadata.csv", b"", "The uploaded file is empty."),
        ("metadata.txt", METADATA_CSV, "Invalid file type. Only .zip and .csv files are accepted."),
        ("metadata.zip", b"invalid ZIP archive", "The uploaded file is not a valid ZIP archive."),
        ("metadata.zip", make_zip({"README": b"notes"}), "ZIP archive 'metadata.zip' contains no CSV files."),
        (
            "metadata.zip",
            make_zip({"first.csv": METADATA_CSV, "nested/empty.csv": b""}),
            "CSV member 'nested/empty.csv' in 'metadata.zip' is empty.",
        ),
    ],
)
async def test_import_data_rejects_invalid_uploads(
    authenticated_client: AsyncClient, background_task: AsyncMock, filename: str, contents: bytes, message: str
) -> None:
    response = await authenticated_client.post(
        IMPORT_ENDPOINT,
        params={"upload_type": "metadata"},
        files={"file": (filename, contents, "application/octet-stream")},
    )

    assert response.status_code == 400
    assert response.json() == {"detail": message}

    background_task.assert_not_called()


@pytest.mark.parametrize(
    ("params", "file_field", "expected_location"),
    [
        ({}, "file", ["query", "upload_type"]),
        ({"upload_type": "unknown"}, "file", ["query", "upload_type"]),
        ({"upload_type": "metadata"}, None, ["body", "file"]),
        ({"upload_type": "metadata"}, "wrong_field", ["body", "file"]),
    ],
)
async def test_import_data_rejects_invalid_requests(
    authenticated_client: AsyncClient,
    background_task: AsyncMock,
    params: dict[str, str],
    file_field: str | None,
    expected_location: list[str],
) -> None:
    files = {file_field: ("metadata.csv", METADATA_CSV, "text/csv")} if file_field is not None else None
    response = await authenticated_client.post(IMPORT_ENDPOINT, params=params, files=files)

    assert response.status_code == 422

    errors = response.json()["detail"]

    assert isinstance(errors, list)
    assert errors
    assert any(error["loc"] == expected_location for error in errors)

    background_task.assert_not_called()


async def test_import_data_logs_background_validation_failure(
    authenticated_client: AsyncClient, client: AsyncClient, seeded_cohort: None, caplog: pytest.LogCaptureFixture
) -> None:
    contents = b"cohort,color\nStudy B,#654321\n"

    with caplog.at_level(logging.INFO, logger=import_tasks.__name__):
        response = await authenticated_client.post(
            IMPORT_ENDPOINT,
            params={"upload_type": "metadata"},
            files={"file": ("invalid_metadata.csv", contents, "text/csv")},
        )

    assert response.status_code == 202
    assert response.json() == {"message": "Import of metadata started in the background."}
    assert "Background import failed for 'invalid_metadata.csv'" in caplog.messages
    assert not any(message.startswith("Background import completed successfully") for message in caplog.messages)

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A"]


async def test_zip_import_logs_failing_member_and_keeps_earlier_commit(
    authenticated_client: AsyncClient, client: AsyncClient, caplog: pytest.LogCaptureFixture
) -> None:
    contents = make_zip({"first.csv": METADATA_CSV, "nested/incomplete.csv": b"cohort,color\nStudy B,#654321\n"})
    with caplog.at_level(logging.ERROR, logger=import_tasks.__name__):
        response = await authenticated_client.post(
            IMPORT_ENDPOINT,
            params={"upload_type": "metadata"},
            files={"file": ("metadata.zip", contents, "application/zip")},
        )

    assert response.status_code == 202
    assert "Import source: 'metadata.zip::nested/incomplete.csv'" in caplog.text
    assert "missing required columns" in caplog.text
    cohorts = await client.get("/cohorts/")
    assert cohorts.status_code == 200
    assert cohorts.json() == ["Study A"]


async def test_import_data_requires_authentication(
    client: AsyncClient, background_task: AsyncMock, db_engine: AsyncEngine
) -> None:
    response = await client.post(
        IMPORT_ENDPOINT, params={"upload_type": "metadata"}, files={"file": ("metadata.csv", METADATA_CSV, "text/csv")}
    )

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"

    background_task.assert_not_called()
    counts = await get_table_counts(db_engine)

    assert all(count == 0 for count in counts.values())


async def test_delete_database_requires_authentication(client: AsyncClient, seeded_cohort: None) -> None:
    response = await client.delete(DELETE_ENDPOINT)

    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A"]


async def test_delete_database_recreates_all_managed_tables(
    authenticated_client: AsyncClient, client: AsyncClient, db_engine: AsyncEngine
) -> None:
    await upload_sample_data(authenticated_client)

    assert await get_table_counts(db_engine) == EXPECTED_TABLE_COUNTS

    response = await authenticated_client.delete(DELETE_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == {"message": "All database tables were recreated successfully."}
    assert await get_table_counts(db_engine) == {name: 0 for name in EXPECTED_TABLE_COUNTS}

    for endpoint in [
        "/cohorts/",
        "/cdm/variables",
        "/cdm/modalities",
        "/biomarkers/",
        "/longitudinal/",
        "/races/",
        "/races/distribution",
    ]:
        response = await client.get(endpoint)

        assert response.status_code == 200
        assert response.json() == []

    response = await authenticated_client.post(
        IMPORT_ENDPOINT, params={"upload_type": "metadata"}, files={"file": ("metadata.csv", METADATA_CSV, "text/csv")}
    )

    assert response.status_code == 202

    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A"]
