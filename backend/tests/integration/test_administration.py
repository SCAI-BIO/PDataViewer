import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.database.administration import recreate_database_schema
from pdataviewer.database.models import (
    Base,
    BiomarkerMeasurement,
    Cohort,
    CohortRace,
    Concept,
    ConceptSource,
    LongitudinalMeasurement,
    Mapping,
    Race,
)

EMPTY_TABLE_COUNTS = {
    "cohorts": 0,
    "concepts": 0,
    "mappings": 0,
    "biomarker_measurements": 0,
    "longitudinal_measurements": 0,
    "race": 0,
    "cohort_race": 0,
}


async def get_table_counts(engine: AsyncEngine) -> dict[str, int]:
    counts: dict[str, int] = {}

    async with AsyncSession(engine) as session:
        for table in Base.metadata.sorted_tables:
            statement = select(func.count()).select_from(table)
            result = await session.execute(statement)
            counts[table.name] = result.scalar_one()

    return counts


async def populate_database(engine: AsyncEngine) -> None:
    async with AsyncSession(engine) as session:
        cohort = Cohort(name="Study A", color="#123456")
        race = Race(race="White")
        session.add_all([cohort, race])
        await session.flush()
        source = Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None)
        target = Concept(variable="age", source_type=ConceptSource.COHORT, cohort_id=cohort.id)
        session.add_all([source, target])
        await session.flush()

        session.add_all(
            [
                Mapping(source_id=source.id, target_id=target.id, modality="Demographics"),
                BiomarkerMeasurement(
                    variable="Age", participant_id=0, cohort_id=cohort.id, measurement=60.0, diagnosis="PD"
                ),
                LongitudinalMeasurement(
                    variable="Age", months=0, cohort_id=cohort.id, patient_count=80, total_patient_count=100
                ),
                CohortRace(
                    cohort_id=cohort.id,
                    race_id=race.id,
                    selected_count=80,
                    valid_count=100,
                    unknown_count=0,
                    missing_count=0,
                ),
            ]
        )

        await session.commit()


async def test_recreate_database_schema_removes_all_managed_records(db_engine: AsyncEngine) -> None:
    await populate_database(db_engine)

    assert await get_table_counts(db_engine) == {
        "cohorts": 1,
        "concepts": 2,
        "mappings": 1,
        "biomarker_measurements": 1,
        "longitudinal_measurements": 1,
        "race": 1,
        "cohort_race": 1,
    }

    await recreate_database_schema(db_engine)

    assert await get_table_counts(db_engine) == EMPTY_TABLE_COUNTS

    async with AsyncSession(db_engine, expire_on_commit=False) as session:
        cohort = Cohort(name="Study B", color="#654321")
        race = Race(race="Asian")
        session.add_all([cohort, race])
        await session.commit()

        assert cohort.id == 1
        assert race.id == 1


async def test_recreate_database_schema_supports_repeated_execution(db_engine: AsyncEngine) -> None:
    for _ in range(2):
        await recreate_database_schema(db_engine)

        assert await get_table_counts(db_engine) == EMPTY_TABLE_COUNTS


async def test_recreated_schema_preserves_database_constraints(db_engine: AsyncEngine) -> None:
    await recreate_database_schema(db_engine)

    async with AsyncSession(db_engine, expire_on_commit=False) as session:
        cohort = Cohort(name="Study A", color="#123456")
        race = Race(race="White")
        session.add_all([cohort, race])
        await session.commit()
        cohort_id = cohort.id
        race_id = race.id

        session.add_all(
            [
                Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None),
                Concept(variable="Age", source_type=ConceptSource.CDM, cohort_id=None),
            ]
        )

        with pytest.raises(IntegrityError, match="uq_variable_source_cohort"):
            await session.commit()

        await session.rollback()

        session.add(
            CohortRace(
                cohort_id=cohort_id,
                race_id=race_id,
                selected_count=120,
                valid_count=100,
                unknown_count=0,
                missing_count=0,
            )
        )

        with pytest.raises(IntegrityError, match="ck_cohort_race_valid"):
            await session.commit()

        await session.rollback()

        session.add(
            LongitudinalMeasurement(
                variable="Age", months=0, cohort_id=999999, patient_count=80, total_patient_count=100
            )
        )

        with pytest.raises(IntegrityError):
            await session.commit()

        await session.rollback()

    counts = await get_table_counts(db_engine)

    assert counts == {**EMPTY_TABLE_COUNTS, "cohorts": 1, "race": 1}


async def test_recreate_database_schema_preserves_unmanaged_tables(db_engine: AsyncEngine) -> None:
    async with db_engine.begin() as connection:
        await connection.execute(text("CREATE TABLE test_unmanaged_recreation (payload TEXT NOT NULL)"))
        await connection.execute(text("INSERT INTO test_unmanaged_recreation (payload) VALUES ('preserved')"))

    try:
        await populate_database(db_engine)
        await recreate_database_schema(db_engine)

        assert await get_table_counts(db_engine) == EMPTY_TABLE_COUNTS

        async with db_engine.connect() as connection:
            result = await connection.execute(text("SELECT payload FROM test_unmanaged_recreation"))

            assert result.scalar_one() == "preserved"

    finally:
        async with db_engine.begin() as connection:
            await connection.execute(text("DROP TABLE IF EXISTS test_unmanaged_recreation"))
