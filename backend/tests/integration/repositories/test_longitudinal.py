import pytest
import pytest_asyncio
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.database.models import Cohort, LongitudinalMeasurement
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.longitudinal import LongitudinalRepository
from pdataviewer.database.typeddicts import LongitudinalMeasurementRecord
from pdataviewer.parsers.longitudinal import parse_longitudinal

CSV_HEADER = b"months,cohort,patientCount,totalPatientCount\n"

type MeasurementRow = tuple[str, str, float, int, int]


def measurement_rows(records: list[LongitudinalMeasurementRecord]) -> list[MeasurementRow]:
    return sorted(
        (record["variable"], record["cohort"], record["months"], record["patientCount"], record["totalPatientCount"])
        for record in records
    )


@pytest_asyncio.fixture
async def repository(db_session: AsyncSession) -> LongitudinalRepository:
    db_session.add_all(
        [
            Cohort(name="Study A", color="#111111"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study C", color="#333333"),
        ]
    )

    await db_session.commit()
    return LongitudinalRepository(db_session)


async def test_empty_database_returns_empty_results(repository: LongitudinalRepository) -> None:
    assert await repository.get_all() == []
    assert await repository.get_all(variable="Age") == []
    assert await repository.get_all(cohort_name="Study A") == []
    assert await repository.get_all(variable="Age", cohort_name="Study A") == []
    assert await repository.get_variables() == []


async def test_import_measurements_persists_all_fields(
    repository: LongitudinalRepository, db_engine: AsyncEngine
) -> None:
    contents = CSV_HEADER + (b"0, Study A ,100,100\n6.5,Study A,90,100\n12,Study A,80,100\n0,Study B,50,60\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_longitudinal(contents, " Age ", cohort_map=cohort_map))

    await repository.session.commit()
    async with AsyncSession(db_engine) as verification_session:
        verification_repository = LongitudinalRepository(verification_session)

        records = await verification_repository.get_all()

        assert measurement_rows(records) == [
            ("Age", "Study A", 0.0, 100, 100),
            ("Age", "Study A", 6.5, 90, 100),
            ("Age", "Study A", 12.0, 80, 100),
            ("Age", "Study B", 0.0, 50, 60),
        ]

        assert len({record["id"] for record in records}) == 4
        assert all(record["id"] > 0 for record in records)
        assert all(
            set(record) == {"id", "months", "variable", "patientCount", "totalPatientCount", "cohort"}
            for record in records
        )


async def test_get_all_filters_by_variable_and_cohort(repository: LongitudinalRepository) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(
        parse_longitudinal(
            CSV_HEADER + (b"0,Study A,80,100\n12,Study A,60,100\n0,Study C,40,50\n"), "Score", cohort_map=cohort_map
        )
    )
    await repository.import_measurements(
        parse_longitudinal(
            CSV_HEADER + (b"0,Study A,100,100\n12,Study A,80,100\n0,Study B,50,60\n"), "Age", cohort_map=cohort_map
        )
    )

    assert await repository.get_variables() == ["Age", "Score"]

    assert measurement_rows(await repository.get_all()) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
        ("Age", "Study B", 0.0, 50, 60),
        ("Score", "Study A", 0.0, 80, 100),
        ("Score", "Study A", 12.0, 60, 100),
        ("Score", "Study C", 0.0, 40, 50),
    ]

    assert measurement_rows(await repository.get_all(variable="Age")) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
        ("Age", "Study B", 0.0, 50, 60),
    ]

    assert measurement_rows(await repository.get_all(cohort_name="Study A")) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
        ("Score", "Study A", 0.0, 80, 100),
        ("Score", "Study A", 12.0, 60, 100),
    ]

    assert measurement_rows(await repository.get_all(variable="Age", cohort_name="Study A")) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
    ]

    assert await repository.get_all(variable="Unknown") == []
    assert await repository.get_all(cohort_name="Unknown") == []
    assert await repository.get_all(variable="Age", cohort_name="Study C") == []


async def test_import_measurements_deduplicates_identical_rows(repository: LongitudinalRepository) -> None:
    contents = CSV_HEADER + (b"0,Study A,100,100\n0,Study A,100,100\n12,Study A,80,100\n12,Study A,80,100\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_longitudinal(contents, "Age", cohort_map=cohort_map))

    assert measurement_rows(await repository.get_all()) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
    ]


async def test_import_measurements_ignores_existing_records(repository: LongitudinalRepository) -> None:
    original = CSV_HEADER + (b"0,Study A,100,100\n12,Study A,80,100\n")
    updated = CSV_HEADER + (b"0,Study A,90,100\n12,Study A,70,100\n24,Study A,60,100\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_longitudinal(original, "Age", cohort_map=cohort_map))
    original_ids = {record["months"]: record["id"] for record in await repository.get_all()}
    await repository.import_measurements(parse_longitudinal(original, "Age", cohort_map=cohort_map))
    await repository.import_measurements(parse_longitudinal(updated, "Age", cohort_map=cohort_map))
    records = await repository.get_all()

    assert measurement_rows(records) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
        ("Age", "Study A", 24.0, 60, 100),
    ]

    current_ids = {record["months"]: record["id"] for record in records}

    assert current_ids[0.0] == original_ids[0.0]
    assert current_ids[12.0] == original_ids[12.0]


@pytest.mark.parametrize("duplicate_row", [b"0,Study A,90,100\n", b"0,Study A,100,110\n"])
async def test_import_measurements_rejects_conflicting_duplicates(
    repository: LongitudinalRepository, db_session: AsyncSession, duplicate_row: bytes
) -> None:
    contents = CSV_HEADER + b"0,Study A,100,100\n" + duplicate_row

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with pytest.raises(ValueError, match="CSV row 3: conflicting duplicate measurement"):
        await repository.import_measurements(parse_longitudinal(contents, "Age", cohort_map=cohort_map))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_all() == []


async def test_import_measurements_skips_unknown_cohorts(repository: LongitudinalRepository) -> None:
    contents = CSV_HEADER + (b"0,Study A,100,100\n0,Unknown Study,50,60\n12,Study A,80,100\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_longitudinal(contents, "Age", cohort_map=cohort_map))

    assert measurement_rows(await repository.get_all()) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
    ]


@pytest.mark.parametrize("contents", [CSV_HEADER, CSV_HEADER + b"0,Unknown Study,50,60\n"])
async def test_import_measurements_handles_empty_records(repository: LongitudinalRepository, contents: bytes) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_longitudinal(contents, "Age", cohort_map=cohort_map))

    assert await repository.get_all() == []
    assert await repository.get_variables() == []


@pytest.mark.parametrize(
    ("contents", "variable_name", "message"),
    [
        (CSV_HEADER, "", "variable_name"),
        (CSV_HEADER, " ", "variable_name"),
        (b"", "Age", "longitudinal measurement CSV is empty"),
        (b"months,cohort,patientCount\n0,Study A,100\n", "Age", "missing required columns: totalPatientCount"),
    ],
)
async def test_import_measurements_rejects_invalid_input(
    repository: LongitudinalRepository, contents: bytes, variable_name: str, message: str
) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with pytest.raises(ValueError, match=message):
        await repository.import_measurements(parse_longitudinal(contents, variable_name, cohort_map=cohort_map))

    assert await repository.get_all() == []


@pytest.mark.parametrize(
    ("invalid_row", "field"),
    [
        (b"12,,80,100\n", "cohort"),
        (b",Study A,80,100\n", "months"),
        (b"invalid,Study A,80,100\n", "months"),
        (b"inf,Study A,80,100\n", "months"),
        (b"12,Study A,invalid,100\n", "patientCount"),
        (b"12,Study A,80.5,100\n", "patientCount"),
        (b"12,Study A,80,invalid\n", "totalPatientCount"),
    ],
)
async def test_import_measurements_rejects_invalid_rows_atomically(
    repository: LongitudinalRepository, db_session: AsyncSession, invalid_row: bytes, field: str
) -> None:
    contents = CSV_HEADER + b"0,Study A,100,100\n" + invalid_row

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with pytest.raises(ValueError, match=rf"CSV row 3: {field}"):
        await repository.import_measurements(parse_longitudinal(contents, "Age", cohort_map=cohort_map))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_all() == []


async def test_import_measurements_rolls_back_database_errors(
    repository: LongitudinalRepository, db_session: AsyncSession
) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(
        parse_longitudinal(CSV_HEADER + b"0,Study A,100,100\n", "Age", cohort_map=cohort_map)
    )
    await db_session.commit()
    contents = CSV_HEADER + (b"12,Study A,80,100\n24,Study A,60,2147483648\n")

    with pytest.raises(DataError):
        await repository.import_measurements(parse_longitudinal(contents, "Age", cohort_map=cohort_map))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert measurement_rows(await repository.get_all()) == [("Age", "Study A", 0.0, 100, 100)]

    await repository.import_measurements(
        parse_longitudinal(CSV_HEADER + b"12,Study A,80,100\n", "Age", cohort_map=cohort_map)
    )

    assert measurement_rows(await repository.get_all()) == [
        ("Age", "Study A", 0.0, 100, 100),
        ("Age", "Study A", 12.0, 80, 100),
    ]


async def test_database_rejects_duplicate_variable_month_cohort(
    repository: LongitudinalRepository, db_session: AsyncSession
) -> None:
    cohort_ids = await CohortRepository(db_session).get_name_to_id_map()

    db_session.add_all(
        [
            LongitudinalMeasurement(
                variable="Age", months=0, cohort_id=cohort_ids["Study A"], patient_count=100, total_patient_count=100
            ),
            LongitudinalMeasurement(
                variable="Age", months=0, cohort_id=cohort_ids["Study A"], patient_count=90, total_patient_count=100
            ),
        ]
    )

    with pytest.raises(IntegrityError, match="uq_variable_months_cohort"):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_all() == []
