import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort, Concept, ConceptSource, Mapping
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.parsers.concepts import parse_cdm


@pytest_asyncio.fixture
async def repository(db_session: AsyncSession) -> ConceptRepository:
    db_session.add_all([Cohort(name="Study A", color="#111111"), Cohort(name="Study B", color="#222222")])
    await db_session.commit()
    return ConceptRepository(db_session)


@pytest_asyncio.fixture
async def seeded_cdm(repository: ConceptRepository) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B\nScore,score_a,score_b\nMoCA,moca_a,moca_b\nAge,age_a,age_b\n",
            modality="Clinical",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )

    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B\nParticipant ID,id_a,id_b\nAge,age_a,age_b\n",
            modality="Demographics",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )

    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B\nUnmapped,,No total score.\n",
            modality="Unmapped modality",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    await repository.session.commit()


@pytest.mark.parametrize("endpoint", ["/cdm/variables", "/cdm/modalities"])
async def test_cdm_endpoints_return_empty_results(client: AsyncClient, endpoint: str) -> None:
    response = await client.get(endpoint)

    assert response.status_code == 200
    assert response.json() == []


async def test_get_variables_returns_unique_sorted_cdm_variables(client: AsyncClient, seeded_cdm: None) -> None:
    response = await client.get("/cdm/variables")

    assert response.status_code == 200
    assert response.json() == ["Age", "MoCA", "Participant ID", "Score", "Unmapped"]


async def test_get_variables_excludes_cohort_specific_concepts(
    client: AsyncClient, repository: ConceptRepository, db_session: AsyncSession
) -> None:
    cohort_ids = await CohortRepository(db_session).get_name_to_id_map()

    db_session.add_all(
        [
            Concept(variable="Age", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study A"]),
            Concept(variable="Age", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study B"]),
            Concept(variable="Cohort only", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study A"]),
        ]
    )

    await db_session.commit()
    response = await client.get("/cdm/variables")

    assert response.status_code == 200
    assert response.json() == []

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(b"Feature\nAge\n", modality="Demographics", cohort_names=cohort_map.keys()), cohort_map
    )
    await db_session.commit()
    response = await client.get("/cdm/variables")

    assert response.status_code == 200
    assert response.json() == ["Age"]


async def test_get_modalities_returns_unique_sorted_modalities(client: AsyncClient, seeded_cdm: None) -> None:
    response = await client.get("/cdm/modalities")

    assert response.status_code == 200
    assert response.json() == ["Clinical", "Demographics"]


async def test_get_modalities_excludes_imports_without_mappings(
    client: AsyncClient, repository: ConceptRepository
) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B\nAge,,\nScore,No total score.,\n",
            modality="Clinical",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    await repository.session.commit()
    variables_response = await client.get("/cdm/variables")
    modalities_response = await client.get("/cdm/modalities")

    assert variables_response.status_code == 200
    assert variables_response.json() == ["Age", "Score"]
    assert modalities_response.status_code == 200
    assert modalities_response.json() == []


async def test_get_modalities_reflects_mapping_deletion(
    client: AsyncClient, db_session: AsyncSession, seeded_cdm: None
) -> None:
    response = await client.get("/cdm/modalities")

    assert response.status_code == 200
    assert response.json() == ["Clinical", "Demographics"]

    await db_session.execute(delete(Mapping).where(Mapping.modality == "Clinical"))
    await db_session.commit()
    response = await client.get("/cdm/modalities")

    assert response.status_code == 200
    assert response.json() == ["Demographics"]

    variables_response = await client.get("/cdm/variables")

    assert variables_response.status_code == 200
    assert variables_response.json() == ["Age", "MoCA", "Participant ID", "Score", "Unmapped"]
