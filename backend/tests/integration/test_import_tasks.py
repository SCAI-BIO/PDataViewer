import logging
from io import BytesIO
from unittest.mock import AsyncMock, Mock
from zipfile import ZipFile

import pytest
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from pdataviewer.api.schemas import UploadType
from pdataviewer.api.services.imports import prepare_import
from pdataviewer.api.tasks import import_tasks
from pdataviewer.database.models import Cohort, ConceptSource
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohort_race import CohortRaceRepository, RaceDistributionRow
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.database.repositories.longitudinal import LongitudinalRepository
from pdataviewer.database.repositories.race import RaceRepository

METADATA_CSV = (
    b"cohort,participants,healthyControls,prodromalPatients,pdPatients,"
    b"longitudinalPatients,followUpInterval,location,doi,link,color\n"
    b"Study A,2,1,0,1,2,12 months,Germany,10.0000/example,"
    b"https://example.test,#123456\n"
)

CDM_CSV = b"Feature,Study A\nAge,age\n"
BIOMARKER_CSV = b"participantNumber,cohort,measurement,diagnosis\n0,Study A,60,PD\n1,Study A,70,HC\n"

LONGITUDINAL_CSV = (b"months,coort,patientCount,totalPatientCount\n0,Study A,2,2\n12,Study A,1,2\n").replace(
    b"coort", b"cohort"
)

RACE_CSV = b"cohort,race,selected_count,valid_count,unknown_count,missing_count\nStudy A,White,1,2,0,0\n"


@pytest.fixture(autouse=True)
def task_session_factory(db_engine: AsyncEngine, monkeypatch: pytest.MonkeyPatch) -> async_sessionmaker[AsyncSession]:
    factory = async_sessionmaker(bind=db_engine, expire_on_commit=False, autoflush=False)
    monkeypatch.setattr(import_tasks, "AsyncSessionLocal", factory)
    return factory


async def seed_cohort(db_engine: AsyncEngine) -> None:
    async with AsyncSession(db_engine) as session:
        session.add(Cohort(name="Study A", color="#123456"))
        await session.commit()


def make_zip(files: dict[str, bytes]) -> bytes:
    buffer = BytesIO()

    with ZipFile(buffer, "w") as archive:
        for filename, contents in files.items():
            archive.writestr(filename, contents)

    return buffer.getvalue()


async def test_background_import_supports_all_upload_types(
    db_engine: AsyncEngine, caplog: pytest.LogCaptureFixture
) -> None:
    uploads: list[tuple[UploadType, str, bytes]] = [
        (UploadType.METADATA, "metadata.csv", METADATA_CSV),
        (UploadType.CDM, "Demographics.csv", CDM_CSV),
        (UploadType.BIOMARKERS, "Age.csv", BIOMARKER_CSV),
        (UploadType.LONGITUDINAL, "Age.csv", LONGITUDINAL_CSV),
        (UploadType.RACE, "race_counts.csv", RACE_CSV),
    ]

    with caplog.at_level(logging.INFO, logger=import_tasks.__name__):
        for upload_type, filename, contents in uploads:
            prepared = prepare_import(filename=filename, contents=contents, upload_type=upload_type)
            await import_tasks.process_import_background(prepared)

    async with AsyncSession(db_engine) as session:
        cohorts = CohortRepository(session)
        concepts = ConceptRepository(session=session, cohort_repository=cohorts)
        biomarkers = BiomarkerRepository(session=session, cohort_repository=cohorts)
        longitudinal = LongitudinalRepository(session=session, cohort_repository=cohorts)
        cohort_race = CohortRaceRepository(session)

        assert await cohorts.get_names() == ["Study A"]
        assert await concepts.get_modalities() == ["Demographics"]
        assert sorted(await concepts.get_variable_names()) == ["Age", "age"]
        assert await concepts.get_variable_names(ConceptSource.CDM) == ["Age"]
        assert await concepts.get_variable_names(ConceptSource.COHORT) == ["age"]
        assert await biomarkers.get_variables() == ["Age"]
        assert await biomarkers.get_measurement_values("Age", "Study A") == [60.0, 70.0]

        records = await longitudinal.get_all(variable="Age")

        assert sorted(
            (record["months"], record["patientCount"], record["totalPatientCount"]) for record in records
        ) == [
            (0.0, 2, 2),
            (12.0, 1, 2),
        ]

        assert await cohort_race.get_distribution() == [RaceDistributionRow("White", 1, 2, 0, 0)]

    completed_messages = [
        message for message in caplog.messages if message.startswith("Background import completed successfully")
    ]

    assert len(completed_messages) == 5
    assert not any(message.startswith("Background import failed") for message in caplog.messages)


async def test_background_import_processes_zip_archive(
    db_engine: AsyncEngine, caplog: pytest.LogCaptureFixture
) -> None:
    await seed_cohort(db_engine)

    contents = make_zip(
        {
            "Age.csv": BIOMARKER_CSV,
            "Score.csv": (b"participantNumber,cohort,measurement,diagnosis\n0,Study A,10,PD\n1,Study A,20,HC\n"),
            "README.md": b"Documentation",
        }
    )

    prepared = prepare_import(filename="measurements.zip", contents=contents, upload_type=UploadType.BIOMARKERS)

    with caplog.at_level(logging.INFO, logger=import_tasks.__name__):
        await import_tasks.process_import_background(prepared)

    async with AsyncSession(db_engine) as session:
        repository = BiomarkerRepository(session=session, cohort_repository=CohortRepository(session))

        assert await repository.get_variables() == ["Age", "Score"]
        assert await repository.get_measurement_values("Age", "Study A") == [60.0, 70.0]
        assert await repository.get_measurement_values("Score", "Study A") == [10.0, 20.0]

    assert "Background import completed successfully for 'measurements.zip'" in caplog.messages


async def test_background_import_rolls_back_failed_import(
    db_engine: AsyncEngine, caplog: pytest.LogCaptureFixture
) -> None:
    await seed_cohort(db_engine)

    async with AsyncSession(db_engine) as session:
        await CohortRaceRepository(session).import_counts(RACE_CSV)
        await session.commit()

    contents = (
        b"cohort,race,selected_count,valid_count,unknown_count,missing_count\n"
        b"Study A,White,2,2,0,0\n"
        b"Unknown Study,Asian,1,2,0,0\n"
    )

    prepared = prepare_import(filename="race_counts.csv", contents=contents, upload_type=UploadType.RACE)

    with caplog.at_level(logging.INFO, logger=import_tasks.__name__):
        await import_tasks.process_import_background(prepared)

    async with AsyncSession(db_engine) as session:
        repository = CohortRaceRepository(session)

        assert await repository.get_distribution() == [RaceDistributionRow("White", 1, 2, 0, 0)]

        race_repository = RaceRepository(session)

        assert [race.race for race in await race_repository.get_all()] == ["White"]

    assert "Background import failed for 'race_counts.csv'" in caplog.messages
    assert not any(message.startswith("Background import completed successfully") for message in caplog.messages)
    assert any(
        record.name == import_tasks.__name__
        and record.levelno == logging.ERROR
        and record.exc_info is not None
        and isinstance(record.exc_info[1], ValueError)
        for record in caplog.records
    )


@pytest.mark.parametrize(
    ("contents", "expected_rollback"), [(METADATA_CSV, False), (b"cohort,color\nStudy A,#123456\n", True)]
)
async def test_background_import_manages_session_lifecycle(
    task_session_factory: async_sessionmaker[AsyncSession],
    monkeypatch: pytest.MonkeyPatch,
    contents: bytes,
    expected_rollback: bool,
) -> None:
    session = task_session_factory()
    original_close = session.close
    close = AsyncMock(wraps=original_close)
    outcome = Mock()
    event.listen(session.sync_session, "after_commit", outcome.committed)
    event.listen(session.sync_session, "after_rollback", outcome.rolled_back)
    monkeypatch.setattr(session, "close", close)
    factory = Mock(return_value=session)
    monkeypatch.setattr(import_tasks, "AsyncSessionLocal", factory)
    prepared = prepare_import(filename="metadata.csv", contents=contents, upload_type=UploadType.METADATA)

    try:
        await import_tasks.process_import_background(prepared)
        factory.assert_called_once_with()
        close.assert_awaited_once()

        if expected_rollback:
            outcome.rolled_back.assert_called_once()
            outcome.committed.assert_not_called()
        else:
            outcome.rolled_back.assert_not_called()
            outcome.committed.assert_called_once()

        assert not session.in_transaction()

    finally:
        await original_close()


async def test_background_import_handles_session_creation_failure(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    factory = Mock(side_effect=RuntimeError("Session creation failed"))
    monkeypatch.setattr(import_tasks, "AsyncSessionLocal", factory)
    prepared = prepare_import(filename="metadata.csv", contents=METADATA_CSV, upload_type=UploadType.METADATA)

    with caplog.at_level(logging.INFO, logger=import_tasks.__name__):
        await import_tasks.process_import_background(prepared)

    factory.assert_called_once_with()

    assert "Background import failed for 'metadata.csv'" in caplog.messages
    assert not any(message.startswith("Background import completed successfully") for message in caplog.messages)

    assert any(
        record.name == import_tasks.__name__
        and record.levelno == logging.ERROR
        and record.exc_info is not None
        and isinstance(record.exc_info[1], RuntimeError)
        for record in caplog.records
    )


@pytest.mark.parametrize(("upload_type", "first"), [(UploadType.CDM, CDM_CSV), (UploadType.RACE, RACE_CSV)])
async def test_failed_zip_discards_earlier_writes(
    db_engine: AsyncEngine, upload_type: UploadType, first: bytes, caplog: pytest.LogCaptureFixture
) -> None:
    await seed_cohort(db_engine)
    contents = make_zip({"A.csv": first, "B.csv": b"invalid\nvalue\n"})
    await import_tasks.process_import_background(prepare_import("data.zip", contents, upload_type))

    assert "Import source: 'data.zip::B.csv'" in caplog.text
    async with AsyncSession(db_engine) as session:
        cohorts = CohortRepository(session)
        assert await cohorts.get_names() == ["Study A"]
        assert await ConceptRepository(session, cohorts).get_variable_names() == []
        assert await RaceRepository(session).get_all() == []


@pytest.mark.parametrize(
    ("upload_type", "first"), [(UploadType.BIOMARKERS, BIOMARKER_CSV), (UploadType.LONGITUDINAL, LONGITUDINAL_CSV)]
)
async def test_failed_measurement_zip_preserves_completed_variables(
    db_engine: AsyncEngine, upload_type: UploadType, first: bytes, caplog: pytest.LogCaptureFixture
) -> None:
    await seed_cohort(db_engine)
    contents = make_zip({"Age.csv": first, "Broken.csv": b"invalid\nvalue\n", "Score.csv": first})
    await import_tasks.process_import_background(prepare_import("data.zip", contents, upload_type))

    assert "Import source: 'data.zip::Broken.csv'" in caplog.text
    async with AsyncSession(db_engine) as session:
        cohorts = CohortRepository(session)
        repository = BiomarkerRepository if upload_type == UploadType.BIOMARKERS else LongitudinalRepository
        assert await repository(session, cohorts).get_variables() == ["Age"]


async def test_cdm_zip_commits_all_modalities_together(db_engine: AsyncEngine) -> None:
    await seed_cohort(db_engine)
    contents = make_zip({"Demographics.csv": CDM_CSV, "Clinical.csv": b"Feature,Study A\nScore,score\n"})
    async with AsyncSession(db_engine) as session:
        committed = Mock()
        event.listen(session.sync_session, "after_commit", committed)
        service = import_tasks._create_import_service(session)
        await service.process(prepare_import("cdm.zip", contents, UploadType.CDM))
        committed.assert_called_once()

    async with AsyncSession(db_engine) as verification:
        concepts = ConceptRepository(verification, CohortRepository(verification))
        assert await concepts.get_modalities() == ["Clinical", "Demographics"]
