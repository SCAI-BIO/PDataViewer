import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.longitudinal import LongitudinalRepository
from pdataviewer.parsers.longitudinal import parse_longitudinal

LONGITUDINAL_ENDPOINT = "/longitudinal/"
CSV_HEADER = b"months,cohort,patientCount,totalPatientCount\n"

type LongitudinalResponse = list[dict[str, str | int | float]]

AGE_STUDY_A: LongitudinalResponse = [
    {"months": 0.0, "cohort": "Study A", "patientCount": 100, "totalPatientCount": 100},
    {"months": 6.5, "cohort": "Study A", "patientCount": 85, "totalPatientCount": 100},
    {"months": 12.0, "cohort": "Study A", "patientCount": 0, "totalPatientCount": 100},
]

AGE_STUDY_B: LongitudinalResponse = [
    {"months": 0.0, "cohort": "Study B", "patientCount": 60, "totalPatientCount": 60},
    {"months": 12.0, "cohort": "Study B", "patientCount": 42, "totalPatientCount": 60},
]

MOTOR_SCORE_STUDY_A: LongitudinalResponse = [
    {"months": 0.0, "cohort": "Study A", "patientCount": 70, "totalPatientCount": 100},
]

MOTOR_SCORE_STUDY_C: LongitudinalResponse = [
    {"months": 0.0, "cohort": "Study C", "patientCount": 20, "totalPatientCount": 30},
]


@pytest_asyncio.fixture
async def seeded_longitudinal(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Cohort(name="Study D", color="#444444"),
            Cohort(name="Study C", color="#333333"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study A", color="#111111"),
        ]
    )

    await db_session.commit()

    repository = LongitudinalRepository(db_session)

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(
        parse_longitudinal(
            CSV_HEADER + (b"0,Study C,20,30\n0,Study A,70,100\n"), variable_name="Motor score", cohort_map=cohort_map
        )
    )

    await repository.import_measurements(
        parse_longitudinal(
            CSV_HEADER
            + (b"12,Study B,42,60\n6.5,Study A,85,100\n0,Study B,60,60\n12,Study A,0,100\n0,Study A,100,100\n"),
            variable_name="Age",
            cohort_map=cohort_map,
        )
    )
    await db_session.commit()


@pytest.mark.parametrize(
    "endpoint", [LONGITUDINAL_ENDPOINT, f"{LONGITUDINAL_ENDPOINT}Age", f"{LONGITUDINAL_ENDPOINT}Age/Study A"]
)
async def test_longitudinal_endpoints_return_empty_results(client: AsyncClient, endpoint: str) -> None:
    response = await client.get(endpoint)

    assert response.status_code == 200
    assert response.json() == []


async def test_get_longitudinal_variables_returns_unique_sorted_variables(
    client: AsyncClient, seeded_longitudinal: None
) -> None:
    response = await client.get(LONGITUDINAL_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == ["Age", "Motor score"]


@pytest.mark.parametrize(
    ("variable", "expected"),
    [("Age", AGE_STUDY_A + AGE_STUDY_B), ("Motor score", MOTOR_SCORE_STUDY_A + MOTOR_SCORE_STUDY_C)],
)
async def test_get_longitudinal_data_filters_by_variable(
    client: AsyncClient, seeded_longitudinal: None, variable: str, expected: LongitudinalResponse
) -> None:
    response = await client.get(f"{LONGITUDINAL_ENDPOINT}{variable}")

    assert response.status_code == 200

    records = sorted(response.json(), key=lambda record: (record["cohort"], record["months"]))

    assert records == expected
    assert all(isinstance(record["months"], float) for record in records)
    assert all(
        isinstance(record["patientCount"], int) and isinstance(record["totalPatientCount"], int) for record in records
    )


@pytest.mark.parametrize(
    ("variable", "cohort", "expected"),
    [
        ("Age", "Study A", AGE_STUDY_A),
        ("Age", "Study B", AGE_STUDY_B),
        ("Motor score", "Study A", MOTOR_SCORE_STUDY_A),
        ("Motor score", "Study C", MOTOR_SCORE_STUDY_C),
    ],
)
async def test_get_longitudinal_data_for_cohort_filters_by_variable_and_cohort(
    client: AsyncClient, seeded_longitudinal: None, variable: str, cohort: str, expected: LongitudinalResponse
) -> None:
    response = await client.get(f"{LONGITUDINAL_ENDPOINT}{variable}/{cohort}")

    assert response.status_code == 200

    records = sorted(response.json(), key=lambda record: record["months"])

    assert records == expected


@pytest.mark.parametrize(
    "endpoint",
    [
        f"{LONGITUDINAL_ENDPOINT}Unknown",
        f"{LONGITUDINAL_ENDPOINT}Age/Unknown",
        f"{LONGITUDINAL_ENDPOINT}Age/Study C",
        f"{LONGITUDINAL_ENDPOINT}Age/Study D",
        f"{LONGITUDINAL_ENDPOINT}Motor score/Study B",
        f"{LONGITUDINAL_ENDPOINT}Unknown/Study A",
    ],
)
async def test_longitudinal_endpoints_return_empty_results_without_matches(
    client: AsyncClient, seeded_longitudinal: None, endpoint: str
) -> None:
    response = await client.get(endpoint)

    assert response.status_code == 200
    assert response.json() == []
