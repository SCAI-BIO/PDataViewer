import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import BiomarkerMeasurement, Cohort, LongitudinalMeasurement
from pdataviewer.database.repositories.cohorts import CohortRepository


@pytest_asyncio.fixture
async def seeded_cohorts(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Cohort(
                name="Study C",
                participants=10,
                control_participants=0,
                prodromal_participants=0,
                pd_participants=10,
                longitudinal_participants=0,
                color="#333333",
            ),
            Cohort(
                name="Study A",
                participants=100,
                control_participants=30,
                prodromal_participants=10,
                pd_participants=60,
                longitudinal_participants=80,
                follow_up_interval="12 months",
                location="Germany",
                doi="10.0000/example",
                link="https://example.test",
                color="#111111",
            ),
            Cohort(name="Study B", color="#222222"),
        ]
    )

    await db_session.commit()


@pytest.mark.parametrize(("endpoint", "expected"), [("/cohorts/", []), ("/cohorts/metadata", {})])
async def test_cohort_endpoints_return_empty_results(
    client: AsyncClient, endpoint: str, expected: list[str] | dict[str, object]
) -> None:
    response = await client.get(endpoint)

    assert response.status_code == 200
    assert response.json() == expected


async def test_get_cohort_names_returns_alphabetically_sorted_names(client: AsyncClient, seeded_cohorts: None) -> None:
    response = await client.get("/cohorts/")

    assert response.status_code == 200
    assert response.json() == ["Study A", "Study B", "Study C"]


async def test_get_cohort_metadata_serializes_all_fields(client: AsyncClient, seeded_cohorts: None) -> None:
    response = await client.get("/cohorts/metadata")

    assert response.status_code == 200

    assert response.json() == {
        "Study A": {
            "participants": 100,
            "controlParticipants": 30,
            "prodromalParticipants": 10,
            "pdParticipants": 60,
            "longitudinalParticipants": 80,
            "followUpInterval": "12 months",
            "location": "Germany",
            "doi": "10.0000/example",
            "link": "https://example.test",
            "color": "#111111",
            "longitudinalDataAvailable": False,
        },
        "Study B": {
            "participants": None,
            "controlParticipants": None,
            "prodromalParticipants": None,
            "pdParticipants": None,
            "longitudinalParticipants": None,
            "followUpInterval": None,
            "location": None,
            "doi": None,
            "link": None,
            "color": "#222222",
            "longitudinalDataAvailable": False,
        },
        "Study C": {
            "participants": 10,
            "controlParticipants": 0,
            "prodromalParticipants": 0,
            "pdParticipants": 10,
            "longitudinalParticipants": 0,
            "followUpInterval": None,
            "location": None,
            "doi": None,
            "link": None,
            "color": "#333333",
            "longitudinalDataAvailable": False,
        },
    }


async def test_get_cohort_metadata_reflects_longitudinal_data_availability(
    client: AsyncClient, db_session: AsyncSession, seeded_cohorts: None
) -> None:
    cohort_ids = await CohortRepository(db_session).get_name_to_id_map()

    db_session.add_all(
        [
            LongitudinalMeasurement(
                variable="Age", months=0, cohort_id=cohort_ids["Study B"], patient_count=0, total_patient_count=10
            ),
            LongitudinalMeasurement(
                variable="Age", months=12, cohort_id=cohort_ids["Study B"], patient_count=0, total_patient_count=10
            ),
            BiomarkerMeasurement(
                variable="Age", participant_id=1, cohort_id=cohort_ids["Study C"], measurement=70.0, diagnosis="PD"
            ),
        ]
    )

    await db_session.commit()
    response = await client.get("/cohorts/metadata")

    assert response.status_code == 200

    metadata = response.json()

    assert metadata["Study A"]["longitudinalParticipants"] == 80
    assert metadata["Study A"]["longitudinalDataAvailable"] is False
    assert metadata["Study B"]["longitudinalParticipants"] is None
    assert metadata["Study B"]["longitudinalDataAvailable"] is True
    assert metadata["Study C"]["longitudinalDataAvailable"] is False

    await db_session.execute(
        delete(LongitudinalMeasurement).where(LongitudinalMeasurement.cohort_id == cohort_ids["Study B"])
    )
    await db_session.commit()
    response = await client.get("/cohorts/metadata")

    assert response.status_code == 200
    assert response.json()["Study B"]["longitudinalDataAvailable"] is False
