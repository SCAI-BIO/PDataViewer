import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.parsers.biomarkers import parse_biomarkers

BIOMARKERS_ENDPOINT = "/biomarkers/"
COHORTS_ENDPOINT = "/biomarkers/cohorts"
DIAGNOSES_ENDPOINT = "/biomarkers/diagnoses"
MEASUREMENTS_ENDPOINT = "/biomarkers/cohorts/{cohort}/diagnoses/{diagnosis}"
CSV_HEADER = b"participantNumber,cohort,measurement,diagnosis\n"


@pytest_asyncio.fixture
async def seeded_biomarkers(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Cohort(name="Study D", color="#444444"),
            Cohort(name="Study C", color="#333333"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study A", color="#111111"),
        ]
    )

    await db_session.commit()
    repository = BiomarkerRepository(db_session)
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(
        parse_biomarkers(
            CSV_HEADER + (b"0,Study A,10,PD\n0,Study C,20.25,HC\n"), variable_name="Motor score", cohort_map=cohort_map
        )
    )

    await repository.import_measurements(
        parse_biomarkers(
            CSV_HEADER + (b"0,Study A,62.5,PD\n1,Study A,51,HC\n2,Study A,62.5,PD\n3,Study A,0,HC\n0,Study B,71,PD\n"),
            variable_name="Age",
            cohort_map=cohort_map,
        )
    )
    await db_session.commit()


@pytest.mark.parametrize(
    ("endpoint", "params"),
    [
        (BIOMARKERS_ENDPOINT, {}),
        (COHORTS_ENDPOINT, {"biomarker": "Age"}),
        (DIAGNOSES_ENDPOINT, {"biomarker": "Age"}),
        (MEASUREMENTS_ENDPOINT.format(cohort="Study A", diagnosis="Complete"), {"biomarker": "Age"}),
    ],
)
async def test_biomarker_endpoints_return_empty_results(
    client: AsyncClient, endpoint: str, params: dict[str, str]
) -> None:
    response = await client.get(endpoint, params=params)

    assert response.status_code == 200
    assert response.json() == []


async def test_get_biomarkers_returns_unique_sorted_variables(client: AsyncClient, seeded_biomarkers: None) -> None:
    response = await client.get(BIOMARKERS_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == ["Age", "Motor score"]


@pytest.mark.parametrize(
    ("biomarker", "expected"),
    [("Age", ["Study A", "Study B"]), ("Motor score", ["Study A", "Study C"]), ("Unknown", [])],
)
async def test_get_biomarker_cohorts_filters_by_variable(
    client: AsyncClient, seeded_biomarkers: None, biomarker: str, expected: list[str]
) -> None:
    response = await client.get(COHORTS_ENDPOINT, params={"biomarker": biomarker})

    assert response.status_code == 200
    assert response.json() == expected


@pytest.mark.parametrize(
    ("biomarker", "expected"),
    [
        ("Age", ["Study A (HC Group)", "Study A (PD Group)", "Study A (Complete)", "Study B (PD Group)"]),
        ("Motor score", ["Study A (PD Group)", "Study C (HC Group)"]),
        ("Unknown", []),
    ],
)
async def test_get_biomarker_diagnoses_returns_selectable_groups(
    client: AsyncClient, seeded_biomarkers: None, biomarker: str, expected: list[str]
) -> None:
    response = await client.get(DIAGNOSES_ENDPOINT, params={"biomarker": biomarker})

    assert response.status_code == 200
    assert response.json() == expected


@pytest.mark.parametrize(
    ("biomarker", "cohort", "diagnosis", "expected"),
    [
        ("Age", "Study A", "PD", [62.5, 62.5]),
        ("Age", "Study A", "HC", [51.0, 0.0]),
        ("Age", "Study A", "Complete", [62.5, 51.0, 62.5, 0.0]),
        ("Age", "Study B", "PD", [71.0]),
        ("Age", "Study B", "Complete", [71.0]),
        ("Motor score", "Study A", "PD", [10.0]),
        ("Motor score", "Study C", "HC", [20.25]),
        ("Age", "Study C", "Complete", []),
        ("Age", "Study A", "Unknown", []),
        ("Unknown", "Study A", "Complete", []),
        ("Age", "Unknown", "Complete", []),
    ],
)
async def test_get_filtered_biomarker_data_returns_matching_measurements(
    client: AsyncClient, seeded_biomarkers: None, biomarker: str, cohort: str, diagnosis: str, expected: list[float]
) -> None:
    endpoint = MEASUREMENTS_ENDPOINT.format(cohort=cohort, diagnosis=diagnosis)
    response = await client.get(endpoint, params={"biomarker": biomarker})

    assert response.status_code == 200

    measurements = response.json()

    assert measurements == expected
    assert all(isinstance(measurement, float) for measurement in measurements)


@pytest.mark.parametrize(
    "endpoint", [COHORTS_ENDPOINT, DIAGNOSES_ENDPOINT, MEASUREMENTS_ENDPOINT.format(cohort="Study A", diagnosis="PD")]
)
@pytest.mark.parametrize("params", [{}, {"biomarker": ""}])
async def test_biomarker_endpoints_reject_invalid_query_parameters(
    client: AsyncClient, endpoint: str, params: dict[str, str]
) -> None:
    response = await client.get(endpoint, params=params)

    assert response.status_code == 422

    errors = response.json()["detail"]

    assert isinstance(errors, list)
    assert errors
    assert any(error["loc"] == ["query", "biomarker"] for error in errors)
