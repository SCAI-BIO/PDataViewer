import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.parsers.concepts import parse_cdm

CHORDS_ENDPOINT = "/visualization/chords/"


@pytest_asyncio.fixture
async def seeded_cdm(db_session: AsyncSession) -> None:
    db_session.add_all(
        [
            Cohort(name="Study A", color="#111111"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study C", color="#333333"),
        ]
    )

    await db_session.commit()
    repository = ConceptRepository(db_session)

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B,Study C\n"
            b'Age,"age_a, alternate_age_a",age_b,\n'
            b"Age alias,age_a,age_b,\n"
            b"Score,,score_b,score_c\n"
            b'Solo,"solo_a, alternate_solo_a",,\n'
            b"Unmapped,,No total score.,\n",
            modality="Clinical",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )

    await repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B,Study C\nAge,other_a,,other_c\n",
            modality="Demographics",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    await repository.import_cdm(
        parse_cdm(
            b'Feature,Study A\nSingle,"single_a, alternate_single_a"\n',
            modality="Single cohort",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    await db_session.commit()


async def test_get_chord_diagram_returns_empty_results(client: AsyncClient) -> None:
    response = await client.get(CHORDS_ENDPOINT, params={"modality": "Clinical"})

    assert response.status_code == 200
    assert response.json() == {"nodes": [], "links": []}


@pytest.mark.parametrize("modality", ["Clinical", " Clinical "])
async def test_get_chord_diagram_returns_unique_nodes_and_links(
    client: AsyncClient, seeded_cdm: None, modality: str
) -> None:
    response = await client.get(CHORDS_ENDPOINT, params={"modality": modality})

    assert response.status_code == 200

    data = response.json()

    assert set(data) == {"nodes", "links"}

    nodes = sorted(data["nodes"], key=lambda node: (node["group"], node["name"]))
    links = sorted(data["links"], key=lambda link: (link["source"]["group"], link["source"]["name"]))

    assert nodes == [
        {"name": "age_a", "group": "Study A"},
        {"name": "alternate_age_a", "group": "Study A"},
        {"name": "age_b", "group": "Study B"},
        {"name": "score_b", "group": "Study B"},
        {"name": "score_c", "group": "Study C"},
    ]

    assert links == [
        {"source": {"name": "age_a", "group": "Study A"}, "target": {"name": "age_b", "group": "Study B"}},
        {"source": {"name": "alternate_age_a", "group": "Study A"}, "target": {"name": "age_b", "group": "Study B"}},
        {"source": {"name": "score_b", "group": "Study B"}, "target": {"name": "score_c", "group": "Study C"}},
    ]


async def test_get_chord_diagram_filters_by_modality(client: AsyncClient, seeded_cdm: None) -> None:
    response = await client.get(CHORDS_ENDPOINT, params={"modality": "Demographics"})

    assert response.status_code == 200

    data = response.json()

    assert set(data) == {"nodes", "links"}

    nodes = sorted(data["nodes"], key=lambda node: (node["group"], node["name"]))

    assert nodes == [{"name": "other_a", "group": "Study A"}, {"name": "other_c", "group": "Study C"}]

    assert data["links"] == [
        {"source": {"name": "other_a", "group": "Study A"}, "target": {"name": "other_c", "group": "Study C"}}
    ]


@pytest.mark.parametrize("modality", ["Unknown", "Single cohort"])
async def test_get_chord_diagram_returns_empty_graph_without_cross_cohort_mappings(
    client: AsyncClient, seeded_cdm: None, modality: str
) -> None:
    response = await client.get(CHORDS_ENDPOINT, params={"modality": modality})

    assert response.status_code == 200
    assert response.json() == {"nodes": [], "links": []}


@pytest.mark.parametrize("params", [{}, {"modality": ""}, {"modality": " "}, {"modality": "\t\n"}])
async def test_get_chord_diagram_rejects_invalid_query_parameters(client: AsyncClient, params: dict[str, str]) -> None:
    response = await client.get(CHORDS_ENDPOINT, params=params)

    assert response.status_code == 422

    errors = response.json()["detail"]

    assert isinstance(errors, list)
    assert errors

    assert any(error["loc"] == ["query", "modality"] for error in errors)
