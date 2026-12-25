import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.database.models import Cohort, Concept, ConceptSource, Mapping
from pdataviewer.database.repositories.analytics import AnalyticsRepository
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.database.typeddicts import ChordDiagramData
from pdataviewer.parsers.concepts import parse_cdm


def chord_nodes(data: ChordDiagramData) -> list[tuple[str, str]]:
    return sorted((node["group"], node["name"]) for node in data["nodes"])


def chord_links(data: ChordDiagramData) -> list[tuple[tuple[str, str], tuple[str, str]]]:
    return sorted(
        ((link["source"]["group"], link["source"]["name"]), (link["target"]["group"], link["target"]["name"]))
        for link in data["links"]
    )


@pytest_asyncio.fixture
async def repository(db_session: AsyncSession) -> AnalyticsRepository:
    db_session.add_all(
        [
            Cohort(name="Study A", color="#111111"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study C", color="#333333"),
            Cohort(name="Study D", color="#444444"),
        ]
    )

    await db_session.commit()
    return AnalyticsRepository(session=db_session, cohort_repository=CohortRepository(db_session))


@pytest.fixture
def concept_repository(db_session: AsyncSession) -> ConceptRepository:
    return ConceptRepository(db_session)


@pytest_asyncio.fixture
async def seeded_rankings(repository: AnalyticsRepository, concept_repository: ConceptRepository) -> None:
    contents = (
        b"Feature,Study A,Study B,Study C,Study D\n"
        b'Age,"age_a, alternate_age_a",age_b,age_c,\n'
        b"Score,,score_b,score_c,\n"
        b"MoCA,moca_a,moca_b,,\n"
        b"Unmapped,,No total score.,,\n"
    )

    cohort_map = await CohortRepository(concept_repository.session).get_name_to_id_map()
    await concept_repository.import_cdm(
        parse_cdm(contents, modality="Clinical", cohort_names=cohort_map.keys()), cohort_map
    )
    await concept_repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B\nAge,age_a,age_b\n", modality="Demographics", cohort_names=cohort_map.keys()
        ),
        cohort_map,
    )


async def test_rank_cohorts_calculates_coverage_and_sorts_results(
    repository: AnalyticsRepository, seeded_rankings: None
) -> None:
    result = await repository.rank_cohorts([" MoCA ", "Age", "Score", "Age", " "])

    assert result == [
        {"cohort": "Study B", "found": "3/3 (100.0%)", "missing": []},
        {"cohort": "Study A", "found": "2/3 (66.67%)", "missing": ["Score"]},
        {"cohort": "Study C", "found": "2/3 (66.67%)", "missing": ["MoCA"]},
    ]


async def test_rank_cohorts_preserves_requested_missing_variable_order(
    repository: AnalyticsRepository, seeded_rankings: None
) -> None:
    result = await repository.rank_cohorts(["Score", "Unmapped", "MoCA", "Age"])

    assert result == [
        {"cohort": "Study B", "found": "3/4 (75.0%)", "missing": ["Unmapped"]},
        {"cohort": "Study A", "found": "2/4 (50.0%)", "missing": ["Score", "Unmapped"]},
        {"cohort": "Study C", "found": "2/4 (50.0%)", "missing": ["Unmapped", "MoCA"]},
    ]


async def test_rank_cohorts_returns_empty_list_for_unmapped_variables(
    repository: AnalyticsRepository, seeded_rankings: None
) -> None:
    result = await repository.rank_cohorts(["Unmapped"])

    assert result == []


@pytest.mark.parametrize("variables", [[], [""], [" ", "  "]])
async def test_rank_cohorts_rejects_empty_requests(repository: AnalyticsRepository, variables: list[str]) -> None:
    with pytest.raises(ValueError, match=r"variables.*cannot be empty"):
        await repository.rank_cohorts(variables)


@pytest.mark.parametrize(
    ("variables", "message"),
    [(["Unknown"], "database: Unknown"), (["Age", "Unknown", "age_a"], "database: Unknown, age_a")],
)
async def test_rank_cohorts_rejects_unknown_cdm_variables(
    repository: AnalyticsRepository, seeded_rankings: None, variables: list[str], message: str
) -> None:
    with pytest.raises(ValueError, match=message):
        await repository.rank_cohorts(variables)


async def test_get_chord_diagram_returns_empty_results(repository: AnalyticsRepository) -> None:
    assert await repository.get_chord_diagram("Clinical") == {"nodes": [], "links": []}


@pytest.mark.parametrize("modality", ["", " "])
async def test_get_chord_diagram_rejects_invalid_modality(repository: AnalyticsRepository, modality: str) -> None:
    with pytest.raises(ValueError, match="modality"):
        await repository.get_chord_diagram(modality)


async def test_get_chord_diagram_builds_unique_cross_cohort_links(
    repository: AnalyticsRepository, concept_repository: ConceptRepository
) -> None:
    contents = (
        b"Feature,Study A,Study B,Study C\n"
        b'Age,"age_a, alternate_age_a",age_b,\n'
        b"Age alias,age_a,age_b,\n"
        b"Score,,score_b,score_c\n"
        b'Solo,"solo_a, alternate_solo_a",,\n'
    )

    cohort_map = await CohortRepository(concept_repository.session).get_name_to_id_map()
    await concept_repository.import_cdm(
        parse_cdm(contents, modality="Clinical", cohort_names=cohort_map.keys()), cohort_map
    )
    await concept_repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study C\nAge,other_a,other_c\n", modality="Demographics", cohort_names=cohort_map.keys()
        ),
        cohort_map,
    )
    result = await repository.get_chord_diagram(" Clinical ")

    assert chord_nodes(result) == [
        ("Study A", "age_a"),
        ("Study A", "alternate_age_a"),
        ("Study B", "age_b"),
        ("Study B", "score_b"),
        ("Study C", "score_c"),
    ]

    assert chord_links(result) == [
        (("Study A", "age_a"), ("Study B", "age_b")),
        (("Study A", "alternate_age_a"), ("Study B", "age_b")),
        (("Study B", "score_b"), ("Study C", "score_c")),
    ]

    demographics = await repository.get_chord_diagram("Demographics")

    assert chord_nodes(demographics) == [("Study A", "other_a"), ("Study C", "other_c")]
    assert chord_links(demographics) == [(("Study A", "other_a"), ("Study C", "other_c"))]
    assert await repository.get_chord_diagram("Unknown") == {"nodes": [], "links": []}


async def test_get_chord_diagram_excludes_single_cohort_mappings(
    repository: AnalyticsRepository, concept_repository: ConceptRepository
) -> None:
    cohort_map = await CohortRepository(concept_repository.session).get_name_to_id_map()
    await concept_repository.import_cdm(
        parse_cdm(
            b'Feature,Study A\nAge,"age_a, alternate_age_a"\n', modality="Demographics", cohort_names=cohort_map.keys()
        ),
        cohort_map,
    )

    assert await repository.get_chord_diagram("Demographics") == {"nodes": [], "links": []}


async def test_analytics_normalizes_and_filters_legacy_mappings(
    repository: AnalyticsRepository, db_session: AsyncSession
) -> None:
    cohort_ids = await CohortRepository(db_session).get_name_to_id_map()
    source = Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None)

    targets = [
        Concept(variable=" age_a ", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study A"]),
        Concept(variable="age_a", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study A"]),
        Concept(variable="age_b", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study B"]),
        Concept(variable=" ", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study B"]),
        Concept(variable=" NO TOTAL SCORE. ", source_type=ConceptSource.COHORT, cohort_id=cohort_ids["Study C"]),
        Concept(variable="wrong_source_type", source_type=ConceptSource.CDM, cohort_id=cohort_ids["Study C"]),
    ]

    db_session.add_all([Mapping(source=source, target=target, modality="Clinical") for target in targets])
    await db_session.commit()
    result = await repository.get_chord_diagram("Clinical")

    assert chord_nodes(result) == [("Study A", "age_a"), ("Study B", "age_b")]
    assert chord_links(result) == [(("Study A", "age_a"), ("Study B", "age_b"))]

    ranking = await repository.rank_cohorts(["Age"])

    assert ranking == [
        {"cohort": "Study A", "found": "1/1 (100.0%)", "missing": []},
        {"cohort": "Study B", "found": "1/1 (100.0%)", "missing": []},
    ]


async def test_get_chord_diagram_preserves_links_between_identically_named_variables(
    repository: AnalyticsRepository, concept_repository: ConceptRepository
) -> None:
    cohort_map = await CohortRepository(concept_repository.session).get_name_to_id_map()
    await concept_repository.import_cdm(
        parse_cdm(
            b"Feature,Study A,Study B,Study C,Study D\nAge,age,age,,\nAge at diagnosis,,,age,onset_age\n",
            modality="Demographics",
            cohort_names=cohort_map.keys(),
        ),
        cohort_map,
    )
    result = await repository.get_chord_diagram("Demographics")

    assert chord_links(result) == [
        (("Study A", "age"), ("Study B", "age")),
        (("Study C", "age"), ("Study D", "onset_age")),
    ]
