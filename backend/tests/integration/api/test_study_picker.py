import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.parsers.concepts import parse_cdm

VARIABLES_ENDPOINT = "/study-picker/variables"
RANK_ENDPOINT = "/study-picker/rank"


@pytest_asyncio.fixture
async def seeded_cdm(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Cohort(name="Study D", color="#444444"),
            Cohort(name="Study C", color="#333333"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study A", color="#111111"),
        ]
    )

    await db_session.commit()

    repository = ConceptRepository(db_session)

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B,Study C,Study D\n"
            b'Age,"age_a, alternate_age_a",age_b,age_c,\n'
            b"Score,,score_b,score_c,\n"
            b"MoCA,moca_a,moca_b,,\n"
            b"Unmapped,,No total score.,,\n",
            modality="Clinical",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )

    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B,Study C,Study D\nParticipant ID,id_a,id_b,id_c,id_d\nAge,age_a,age_b,,\n",
            modality="Demographics",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    await db_session.commit()


async def test_get_study_picker_variables_returns_empty_results(client: AsyncClient) -> None:
    response = await client.get(VARIABLES_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == []


async def test_get_study_picker_variables_excludes_structural_identifiers(
    client: AsyncClient, seeded_cdm: None
) -> None:
    response = await client.get(VARIABLES_ENDPOINT)

    assert response.status_code == 200
    assert response.json() == ["Age", "MoCA", "Score", "Unmapped"]

    cdm_response = await client.get("/cdm/variables")

    assert cdm_response.status_code == 200
    assert cdm_response.json() == ["Age", "MoCA", "Participant ID", "Score", "Unmapped"]


async def test_rank_cohorts_returns_ordered_results(client: AsyncClient, seeded_cdm: None) -> None:
    response = await client.post(RANK_ENDPOINT, json=["Score", "MoCA", "Age"])

    assert response.status_code == 200

    assert response.json() == [
        {"cohort": "Study B", "found": "3/3 (100.0%)", "missing": []},
        {"cohort": "Study A", "found": "2/3 (66.67%)", "missing": ["Score"]},
        {"cohort": "Study C", "found": "2/3 (66.67%)", "missing": ["MoCA"]},
    ]


async def test_rank_cohorts_normalizes_requested_variables(client: AsyncClient, seeded_cdm: None) -> None:
    response = await client.post(RANK_ENDPOINT, json=[" Score ", "MoCA", "Age", "Age", " ", "Unmapped"])

    assert response.status_code == 200

    assert response.json() == [
        {"cohort": "Study B", "found": "3/4 (75.0%)", "missing": ["Unmapped"]},
        {"cohort": "Study A", "found": "2/4 (50.0%)", "missing": ["Score", "Unmapped"]},
        {"cohort": "Study C", "found": "2/4 (50.0%)", "missing": ["MoCA", "Unmapped"]},
    ]


async def test_rank_cohorts_preserves_commas_in_missing_variable_names(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    db_session.add_all([Cohort(name="OPDC", color="#111111"), Cohort(name="PPMI", color="#222222")])
    await db_session.commit()
    variable = "MDS-UPDRS - Get Out of Bed, Car, or Deep Chair"
    repository = ConceptRepository(db_session)
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(
            f'Feature,OPDC,PPMI\nAge,age,age\n"{variable}",,visit_item\n'.encode(),
            modality="Clinical",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    await db_session.commit()

    response = await client.post(RANK_ENDPOINT, json=["Age", variable])

    assert response.status_code == 200
    assert response.json() == [
        {"cohort": "PPMI", "found": "2/2 (100.0%)", "missing": []},
        {"cohort": "OPDC", "found": "1/2 (50.0%)", "missing": [variable]},
    ]


async def test_rank_cohorts_returns_empty_results_for_unmapped_variables(
    client: AsyncClient, seeded_cdm: None
) -> None:
    response = await client.post(RANK_ENDPOINT, json=["Unmapped"])

    assert response.status_code == 200
    assert response.json() == []


@pytest.mark.parametrize("body", [[], {"variables": ["Age"]}, "Age", [123], [None]])
async def test_rank_cohorts_rejects_invalid_request_bodies(client: AsyncClient, body: object) -> None:
    response = await client.post(RANK_ENDPOINT, json=body)

    assert response.status_code == 422

    errors = response.json()["detail"]

    assert isinstance(errors, list)
    assert errors
    assert all(error["loc"][0] == "body" for error in errors)


async def test_rank_cohorts_requires_request_body(client: AsyncClient) -> None:
    response = await client.post(RANK_ENDPOINT)

    assert response.status_code == 422

    errors = response.json()["detail"]

    assert any(error["type"] == "missing" and error["loc"] == ["body"] for error in errors)


@pytest.mark.parametrize(
    "variables", [["Participant ID"], ["PARTICIPANT ID"], [" participant id "], ["Age", "Participant ID"]]
)
async def test_rank_cohorts_rejects_structural_identifiers(
    client: AsyncClient, seeded_cdm: None, variables: list[str]
) -> None:
    response = await client.post(RANK_ENDPOINT, json=variables)

    assert response.status_code == 422

    assert response.json() == {"detail": "Participant ID cannot be used for cohort ranking."}


@pytest.mark.parametrize(
    ("variables", "message"),
    [
        (["Unknown"], "Requested CDM variables do not exist in the database: Unknown"),
        (["Age", "age_a"], "Requested CDM variables do not exist in the database: age_a"),
        ([" ", ""], "The 'variables' list cannot be empty"),
    ],
)
async def test_rank_cohorts_rejects_invalid_cdm_variables(
    api_app: FastAPI, seeded_cdm: None, variables: list[str], message: str
) -> None:
    async with AsyncClient(
        transport=ASGITransport(app=api_app, raise_app_exceptions=False), base_url="http://testserver"
    ) as client:
        response = await client.post(RANK_ENDPOINT, json=variables)

    assert response.status_code == 422
    assert response.json() == {"detail": message}
