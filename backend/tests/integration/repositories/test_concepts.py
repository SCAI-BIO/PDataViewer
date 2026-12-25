import pytest
import pytest_asyncio
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import aliased

from pdataviewer.database.models import Cohort, Concept, ConceptSource, Mapping
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.import_records import RawMapping
from pdataviewer.parsers.concepts import parse_cdm


@pytest.fixture
def repository(db_session: AsyncSession) -> ConceptRepository:
    return ConceptRepository(db_session)


@pytest_asyncio.fixture
async def cohort_ids(db_session: AsyncSession) -> dict[str, int]:
    cohorts = [Cohort(name="Study A", color="#111111"), Cohort(name="Study B", color="#222222")]
    db_session.add_all(cohorts)
    await db_session.commit()

    return {cohort.name: cohort.id for cohort in cohorts}


async def read_mappings(session: AsyncSession) -> list[tuple[str, str, str, str]]:
    source = aliased(Concept)
    target = aliased(Concept)

    statement = (
        select(source.variable, Cohort.name, target.variable, Mapping.modality)
        .select_from(Mapping)
        .join(source, Mapping.source_id == source.id)
        .join(target, Mapping.target_id == target.id)
        .join(Cohort, target.cohort_id == Cohort.id)
    )

    result = await session.execute(statement)

    return [
        (source_variable, cohort_name, target_variable, modality)
        for source_variable, cohort_name, target_variable, modality in result.all()
    ]


async def test_empty_database_returns_empty_results(repository: ConceptRepository) -> None:
    assert await repository.get_modalities() == []
    assert await repository.get_variable_names() == []
    assert await repository.get_variable_names(ConceptSource.CDM) == []
    assert await repository.get_variable_names(ConceptSource.COHORT) == []


async def test_import_cdm_persists_concepts_and_mappings(
    repository: ConceptRepository, db_engine: AsyncEngine, cohort_ids: dict[str, int]
) -> None:
    contents = (
        b"Feature,Study A,Study B,Unknown Study,Rank,Definition\n"
        b" Age ,Age,Age,unknown_age,2,Age definition\n"
        b'Score,"Motor A, Motor B",Motor B,unknown_score,2,Score definition\n'
    )

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(parse_cdm(contents, modality=" Clinical ", cohort_names=cohort_map.keys()), cohort_map)

    await repository.session.commit()
    async with AsyncSession(db_engine) as verification_session:
        verification_repository = ConceptRepository(verification_session)

        concepts = (await verification_session.scalars(select(Concept))).all()

        assert len(concepts) == 7

        assert {(concept.variable, concept.source_type, concept.cohort_id) for concept in concepts} == {
            ("Age", ConceptSource.CDM, None),
            ("Score", ConceptSource.CDM, None),
            ("Age", ConceptSource.COHORT, cohort_ids["Study A"]),
            ("Age", ConceptSource.COHORT, cohort_ids["Study B"]),
            ("Motor A", ConceptSource.COHORT, cohort_ids["Study A"]),
            ("Motor B", ConceptSource.COHORT, cohort_ids["Study A"]),
            ("Motor B", ConceptSource.COHORT, cohort_ids["Study B"]),
        }

        mappings = await read_mappings(verification_session)

        assert len(mappings) == 5

        assert set(mappings) == {
            ("Age", "Study A", "Age", "Clinical"),
            ("Age", "Study B", "Age", "Clinical"),
            ("Score", "Study A", "Motor A", "Clinical"),
            ("Score", "Study A", "Motor B", "Clinical"),
            ("Score", "Study B", "Motor B", "Clinical"),
        }

        assert await verification_repository.get_modalities() == ["Clinical"]
        assert await verification_repository.get_variable_names() == ["Age", "Motor A", "Motor B", "Score"]
        assert await verification_repository.get_variable_names(ConceptSource.CDM) == ["Age", "Score"]
        assert await verification_repository.get_variable_names(ConceptSource.COHORT) == ["Age", "Motor A", "Motor B"]


async def test_import_cdm_preserves_numeric_looking_identifiers(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    contents = b"Feature,Study A,Study B\n007,00123,\n7,123,0042\n"

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(parse_cdm(contents, modality="Clinical", cohort_names=cohort_map.keys()), cohort_map)

    assert sorted(await read_mappings(db_session)) == [
        ("007", "Study A", "00123", "Clinical"),
        ("7", "Study A", "123", "Clinical"),
        ("7", "Study B", "0042", "Clinical"),
    ]


async def test_import_cdm_handles_missing_and_duplicate_mapping_values(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    contents = (
        b"Feature,Study A,Study B\n"
        b'Age,"Age A, Age A, , No total score., Age B",No total score.\n'
        b"Age,Age A,\n"
        b"Score,,\n"
        b",ignored,ignored\n"
        b"   ,ignored,ignored\n"
        b"Empty, ,NO TOTAL SCORE.\n"
    )

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(contents, modality="Demographics", cohort_names=cohort_map.keys()), cohort_map
    )
    assert await repository.get_variable_names(ConceptSource.CDM) == ["Age", "Empty", "Score"]
    assert await repository.get_variable_names(ConceptSource.COHORT) == ["Age A", "Age B"]

    mappings = await read_mappings(db_session)

    assert len(mappings) == 2
    assert set(mappings) == {("Age", "Study A", "Age A", "Demographics"), ("Age", "Study A", "Age B", "Demographics")}


async def test_import_cdm_ignores_default_metadata_columns(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    db_session.add_all([Cohort(name="Rank", color="#333333"), Cohort(name="Definition", color="#444444")])

    await db_session.commit()

    contents = b"Feature,Study A,Rank,Definition\nAge,age,2,Age definition\n"

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(contents, modality="Demographics", cohort_names=cohort_map.keys()), cohort_map
    )

    assert await repository.get_variable_names(ConceptSource.COHORT) == ["age"]
    assert await read_mappings(db_session) == [("Age", "Study A", "age", "Demographics")]


async def test_import_cdm_respects_custom_ignored_columns(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    contents = b"Feature,Study A,Study B\nAge,age_a,age_b\n"

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(contents, modality="Demographics", columns_to_ignore={"Study B"}, cohort_names=cohort_map.keys()),
        cohort_map,
    )
    assert await repository.get_variable_names(ConceptSource.COHORT) == ["age_a"]
    assert await read_mappings(db_session) == [("Age", "Study A", "age_a", "Demographics")]


async def test_import_cdm_without_registered_cohorts(repository: ConceptRepository, db_session: AsyncSession) -> None:
    contents = b"Feature,Study A\nAge,age\n"
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(
        parse_cdm(contents, modality="Demographics", cohort_names=cohort_map.keys()), cohort_map
    )

    assert await repository.get_variable_names(ConceptSource.CDM) == ["Age"]
    assert await repository.get_variable_names(ConceptSource.COHORT) == []
    assert await repository.get_modalities() == []
    assert await read_mappings(db_session) == []


@pytest.mark.parametrize("contents", [b"Feature,Study A\n", b"Feature,Study A\n,ignored\n   ,ignored\n"])
async def test_import_cdm_handles_empty_features(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int], contents: bytes
) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(parse_cdm(contents, modality="Clinical", cohort_names=cohort_map.keys()), cohort_map)

    assert await repository.get_variable_names() == []
    assert await repository.get_modalities() == []
    assert await read_mappings(db_session) == []


async def test_import_cdm_is_idempotent_and_preserves_distinct_modalities(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    contents = b"Feature,Study A\nAge,age\n"
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_cdm(parse_cdm(contents, modality="Clinical", cohort_names=cohort_map.keys()), cohort_map)
    original_concepts = (await db_session.scalars(select(Concept))).all()
    original_ids = {concept.id for concept in original_concepts}

    assert len(original_ids) == 2

    await repository.import_cdm(parse_cdm(contents, modality="Clinical", cohort_names=cohort_map.keys()), cohort_map)
    mappings = await read_mappings(db_session)

    assert mappings == [("Age", "Study A", "age", "Clinical")]

    await repository.import_cdm(
        parse_cdm(contents, modality="Demographics", cohort_names=cohort_map.keys()), cohort_map
    )
    concepts = (await db_session.scalars(select(Concept))).all()

    assert len(concepts) == 2
    assert {concept.id for concept in concepts} == original_ids

    mappings = await read_mappings(db_session)

    assert len(mappings) == 2
    assert set(mappings) == {("Age", "Study A", "age", "Clinical"), ("Age", "Study A", "age", "Demographics")}
    assert await repository.get_modalities() == ["Clinical", "Demographics"]


@pytest.mark.parametrize(
    ("contents", "modality", "message"),
    [
        (b"Feature\nAge\n", "", "modality"),
        (b"Feature\nAge\n", " ", "modality"),
        (b"", "Clinical", "CDM CSV is empty"),
        (b"Study A\nage\n", "Clinical", "missing required columns: Feature"),
    ],
)
async def test_import_cdm_rejects_invalid_input(
    repository: ConceptRepository, db_session: AsyncSession, contents: bytes, modality: str, message: str
) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with pytest.raises(ValueError, match=message):
        await repository.import_cdm(parse_cdm(contents, modality=modality, cohort_names=cohort_map.keys()), cohort_map)

    assert await repository.get_variable_names() == []
    assert await read_mappings(db_session) == []


async def test_database_rejects_duplicate_cdm_concepts_with_null_cohort(
    repository: ConceptRepository, db_session: AsyncSession
) -> None:
    db_session.add_all(
        [
            Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None),
            Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None),
        ]
    )

    with pytest.raises(IntegrityError, match="uq_variable_source_cohort"):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_variable_names() == []


async def test_import_cdm_rolls_back_concepts_when_mapping_insert_fails(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    contents = b"Feature,Study A\nAge,age\n"
    await db_session.execute(
        text("ALTER TABLE mappings ADD CONSTRAINT test_reject_modality CHECK (modality <> 'Rejected')")
    )

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with pytest.raises(IntegrityError, match="test_reject_modality"):
        await repository.import_cdm(
            parse_cdm(contents, modality="Rejected", cohort_names=cohort_map.keys()), cohort_map
        )

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_variable_names() == []
    assert await read_mappings(db_session) == []

    await repository.import_cdm(parse_cdm(contents, modality="Rejected", cohort_names=cohort_map.keys()), cohort_map)

    assert await read_mappings(db_session) == [("Age", "Study A", "age", "Rejected")]


async def test_insert_mappings_skips_unresolved_identifiers(
    repository: ConceptRepository, db_session: AsyncSession, cohort_ids: dict[str, int]
) -> None:
    cohort_id = cohort_ids["Study A"]
    source = Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None)
    target = Concept(variable="age", source_type=ConceptSource.COHORT, cohort_id=cohort_id)
    db_session.add_all([source, target])
    await db_session.flush()

    raw_mappings = {
        RawMapping(cdm_variable="Age", cohort_name="Study A", cohort_variable="age"),
        RawMapping(cdm_variable="Unknown variable", cohort_name="Study A", cohort_variable="age"),
        RawMapping(cdm_variable="Age", cohort_name="Unknown cohort", cohort_variable="age"),
        RawMapping(cdm_variable="Age", cohort_name="Study A", cohort_variable="unknown_column"),
    }

    await repository._insert_mappings(
        raw_mappings=raw_mappings,
        modality="Demographics",
        cohort_map=cohort_ids,
        cdm_concept_map={"Age": source.id},
        cohort_concept_map={("age", cohort_id): target.id},
    )

    await db_session.commit()

    assert await read_mappings(db_session) == [("Age", "Study A", "age", "Demographics")]
