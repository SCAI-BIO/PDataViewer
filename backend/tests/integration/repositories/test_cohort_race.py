import pytest
import pytest_asyncio
from sqlalchemy import delete
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.database.models import Cohort, CohortRace
from pdataviewer.database.repositories.cohort_race import CohortRaceRepository, RaceDistributionRow
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.race import RaceRepository
from pdataviewer.parsers.cohort_race import parse_counts

CSV_HEADER = b"cohort,race,selected_count,valid_count,unknown_count,missing_count\n"

SAMPLE_COUNTS = CSV_HEADER + (
    b"Study A,White,6,10,2,1\n"
    b"Study A,Asian,4,11,1,1\n"
    b"Study B,White,2,7,1,2\n"
    b"Study B,Asian,4,8,0,2\n"
    b"Study B,Black or African American,0,9,0,1\n"
)


@pytest_asyncio.fixture
async def repository(db_session: AsyncSession) -> CohortRaceRepository:
    db_session.add_all(
        [
            Cohort(name="Study A", color="#111111"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study C", color="#333333"),
        ]
    )

    await db_session.commit()
    return CohortRaceRepository(db_session)


@pytest_asyncio.fixture
async def seeded_ids(repository: CohortRaceRepository, db_session: AsyncSession) -> tuple[int, int]:
    race_repository = RaceRepository(db_session)
    await race_repository.ensure_categories(["White"])
    cohort_ids = await CohortRepository(db_session).get_name_to_id_map()
    race_ids = await race_repository.get_name_to_id_map()
    return cohort_ids["Study A"], race_ids["White"]


async def test_empty_database_returns_empty_results(repository: CohortRaceRepository) -> None:
    assert await repository.get_cohort_names() == []
    assert await repository.get_by_cohort("Study A") == []
    assert await repository.get_distribution() == []
    assert await repository.get_distribution(["Study A"]) == []
    assert await repository.get_distribution([]) == []


async def test_import_counts_persists_all_fields(repository: CohortRaceRepository, db_engine: AsyncEngine) -> None:
    contents = CSV_HEADER + (b" Study A , White ,6,10,2,1\nStudy A,Asian,4,11,1,1\nStudy B,White,2,7,1,2\n")
    await repository.import_counts(parse_counts(contents))

    await repository.session.commit()
    async with AsyncSession(db_engine) as verification_session:
        verification_repository = CohortRaceRepository(verification_session)

        assert await verification_repository.get_cohort_names() == ["Study A", "Study B"]

        records = await verification_repository.get_by_cohort("Study A")

        assert len(records) == 2

        assert {
            record.race.race: (record.selected_count, record.valid_count, record.unknown_count, record.missing_count)
            for record in records
        } == {"White": (6, 10, 2, 1), "Asian": (4, 11, 1, 1)}

        assert [record.race_id for record in records] == sorted(record.race_id for record in records)
        assert await verification_repository.get_by_cohort("Study C") == []
        assert await verification_repository.get_by_cohort("Unknown") == []

        race_ids = await RaceRepository(verification_session).get_name_to_id_map()

        assert set(race_ids) == {"White", "Asian"}


async def test_get_distribution_aggregates_and_filters_cohorts(
    repository: CohortRaceRepository, db_session: AsyncSession
) -> None:
    await repository.import_counts(parse_counts(SAMPLE_COUNTS))
    await RaceRepository(db_session).ensure_categories(["Native Hawaiian or Other Pacific Islander"])

    assert await repository.get_cohort_names() == ["Study A", "Study B"]

    expected = [
        RaceDistributionRow("Asian", 8, 19, 1, 3),
        RaceDistributionRow("White", 8, 17, 3, 3),
        RaceDistributionRow("Black or African American", 0, 9, 0, 1),
    ]

    assert await repository.get_distribution() == expected
    assert await repository.get_distribution(["Study A", "Study B"]) == expected
    assert await repository.get_distribution(["Study A", "Study A", "Study B"]) == expected
    assert await repository.get_distribution(["Study A"]) == [
        RaceDistributionRow("White", 6, 10, 2, 1),
        RaceDistributionRow("Asian", 4, 11, 1, 1),
    ]

    assert await repository.get_distribution(["Study B"]) == [
        RaceDistributionRow("Asian", 4, 8, 0, 2),
        RaceDistributionRow("White", 2, 7, 1, 2),
        RaceDistributionRow("Black or African American", 0, 9, 0, 1),
    ]

    assert await repository.get_distribution(["Study A", "Unknown"]) == await repository.get_distribution(["Study A"])
    assert await repository.get_distribution(["Study C"]) == []
    assert await repository.get_distribution(["Unknown"]) == []
    assert await repository.get_distribution([]) == []


async def test_import_counts_updates_existing_records(
    repository: CohortRaceRepository, db_session: AsyncSession
) -> None:
    original = CSV_HEADER + (b"Study A,White,6,10,2,1\nStudy A,Asian,4,11,1,1\nStudy B,White,2,7,1,2\n")
    updated = CSV_HEADER + (b"Study A,White,3,9,3,2\nStudy B,Black or African American,1,7,0,3\n")
    await repository.import_counts(parse_counts(original))
    race_repository = RaceRepository(db_session)
    original_ids = await race_repository.get_name_to_id_map()
    await repository.import_counts(parse_counts(updated))
    await repository.import_counts(parse_counts(updated))

    assert await repository.get_distribution(["Study A"]) == [
        RaceDistributionRow("Asian", 4, 11, 1, 1),
        RaceDistributionRow("White", 3, 9, 3, 2),
    ]

    assert await repository.get_distribution(["Study B"]) == [
        RaceDistributionRow("White", 2, 7, 1, 2),
        RaceDistributionRow("Black or African American", 1, 7, 0, 3),
    ]

    assert await repository.get_distribution() == [
        RaceDistributionRow("White", 5, 16, 4, 4),
        RaceDistributionRow("Asian", 4, 11, 1, 1),
        RaceDistributionRow("Black or African American", 1, 7, 0, 3),
    ]

    current_ids = await race_repository.get_name_to_id_map()

    assert current_ids["White"] == original_ids["White"]
    assert current_ids["Asian"] == original_ids["Asian"]
    assert len(current_ids) == 3


async def test_import_counts_handles_header_only_csv(repository: CohortRaceRepository) -> None:
    await repository.import_counts(parse_counts(SAMPLE_COUNTS))
    original = await repository.get_distribution()
    await repository.import_counts(parse_counts(CSV_HEADER))

    assert await repository.get_distribution() == original


@pytest.mark.parametrize(
    ("contents", "message"),
    [
        (b"", "cohort race CSV is empty"),
        (b"cohort,race,selected_count\nStudy A,White,5\n", "missing required columns"),
    ],
)
async def test_import_counts_rejects_invalid_csv(
    repository: CohortRaceRepository, contents: bytes, message: str
) -> None:
    with pytest.raises(ValueError, match=message):
        await repository.import_counts(parse_counts(contents))

    assert await repository.get_distribution() == []


@pytest.mark.parametrize(
    ("invalid_row", "message"),
    [
        (b",Asian,4,10,0,0\n", "cohort"),
        (b"Study A, ,4,10,0,0\n", "race"),
        (b"Study A,Asian,invalid,10,0,0\n", "selected_count"),
        (b"Study A,Asian,4,10.5,0,0\n", "valid_count"),
        (b"Study A,Asian,4,10,,0\n", "unknown_count"),
        (b"Study A,Asian,4,10,0,invalid\n", "missing_count"),
        (b"Study A,Asian,-1,10,0,0\n", "Counts must be nonnegative"),
        (b"Study A,Asian,0,-1,0,0\n", "Counts must be nonnegative"),
        (b"Study A,Asian,4,10,-1,0\n", "Counts must be nonnegative"),
        (b"Study A,Asian,4,10,0,-1\n", "Counts must be nonnegative"),
        (b"Study A,Asian,11,10,0,0\n", "selected_count cannot exceed valid_count"),
    ],
)
async def test_import_counts_rejects_invalid_rows_atomically(
    repository: CohortRaceRepository, db_session: AsyncSession, invalid_row: bytes, message: str
) -> None:
    contents = CSV_HEADER + b"Study A,White,6,10,2,1\n" + invalid_row

    with pytest.raises(ValueError, match=rf"row 3: {message}"):
        await repository.import_counts(parse_counts(contents))

    assert await repository.get_distribution() == []
    assert await RaceRepository(db_session).get_all() == []


@pytest.mark.parametrize("duplicate_row", [b"Study A,White,6,10,2,1\n", b" Study A , White ,5,10,2,1\n"])
async def test_import_counts_rejects_duplicate_cohort_race_pairs(
    repository: CohortRaceRepository, db_session: AsyncSession, duplicate_row: bytes
) -> None:
    contents = CSV_HEADER + b"Study A,White,6,10,2,1\n" + duplicate_row

    with pytest.raises(ValueError, match="row 3: Duplicate cohort/race: Study A/White"):
        await repository.import_counts(parse_counts(contents))

    assert await repository.get_distribution() == []
    assert await RaceRepository(db_session).get_all() == []


async def test_import_counts_rolls_back_unknown_cohorts(
    repository: CohortRaceRepository, db_session: AsyncSession
) -> None:
    await repository.import_counts(parse_counts(CSV_HEADER + b"Study A,White,6,10,2,1\n"))
    race_repository = RaceRepository(db_session)
    original_ids = await race_repository.get_name_to_id_map()
    await db_session.commit()
    contents = CSV_HEADER + (b"Study A,White,8,10,2,1\nUnknown Study,Asian,4,10,0,0\n")

    with pytest.raises(ValueError, match="row 3: Unknown cohort: Unknown Study"):
        await repository.import_counts(parse_counts(contents))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_distribution() == [RaceDistributionRow("White", 6, 10, 2, 1)]
    assert await race_repository.get_name_to_id_map() == original_ids

    await repository.import_counts(parse_counts(CSV_HEADER + b"Study A,Asian,4,10,0,0\n"))

    assert await repository.get_distribution() == [
        RaceDistributionRow("White", 6, 10, 2, 1),
        RaceDistributionRow("Asian", 4, 10, 0, 0),
    ]


async def test_import_counts_rolls_back_database_errors(
    repository: CohortRaceRepository, db_session: AsyncSession
) -> None:
    await repository.import_counts(parse_counts(CSV_HEADER + b"Study A,White,6,10,2,1\n"))
    race_repository = RaceRepository(db_session)
    original_ids = await race_repository.get_name_to_id_map()
    await db_session.commit()
    contents = CSV_HEADER + (b"Study A,White,8,10,2,1\nStudy B,Asian,4,2147483648,0,0\n")

    with pytest.raises(DataError):
        await repository.import_counts(parse_counts(contents))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_distribution() == [RaceDistributionRow("White", 6, 10, 2, 1)]
    assert await race_repository.get_name_to_id_map() == original_ids

    await repository.import_counts(parse_counts(CSV_HEADER + b"Study A,White,8,10,2,1\n"))

    assert await repository.get_distribution() == [RaceDistributionRow("White", 8, 10, 2, 1)]


@pytest.mark.parametrize(
    ("counts", "constraint"),
    [
        ((-1, 10, 0, 0), "ck_cohort_race_valid"),
        ((0, -1, 0, 0), "ck_cohort_race_valid"),
        ((11, 10, 0, 0), "ck_cohort_race_valid"),
        ((4, 10, -1, 0), "ck_cohort_race_missing"),
        ((4, 10, 0, -1), "ck_cohort_race_missing"),
    ],
)
async def test_database_enforces_count_constraints(
    repository: CohortRaceRepository,
    db_session: AsyncSession,
    seeded_ids: tuple[int, int],
    counts: tuple[int, int, int, int],
    constraint: str,
) -> None:
    cohort_id, race_id = seeded_ids
    selected, valid, unknown, missing = counts

    db_session.add(
        CohortRace(
            cohort_id=cohort_id,
            race_id=race_id,
            selected_count=selected,
            valid_count=valid,
            unknown_count=unknown,
            missing_count=missing,
        )
    )

    with pytest.raises(IntegrityError, match=constraint):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_distribution() == []


async def test_database_rejects_duplicate_cohort_race_primary_key(
    repository: CohortRaceRepository, db_session: AsyncSession, seeded_ids: tuple[int, int]
) -> None:
    cohort_id, race_id = seeded_ids

    db_session.add_all(
        [
            CohortRace(cohort_id=cohort_id, race_id=race_id, selected_count=6, valid_count=10),
            CohortRace(cohort_id=cohort_id, race_id=race_id, selected_count=4, valid_count=10),
        ]
    )

    with pytest.raises(IntegrityError):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_distribution() == []


@pytest.mark.parametrize("missing_reference", ["cohort", "race"])
async def test_database_enforces_foreign_keys(
    repository: CohortRaceRepository, db_session: AsyncSession, seeded_ids: tuple[int, int], missing_reference: str
) -> None:
    cohort_id, race_id = seeded_ids

    if missing_reference == "cohort":
        cohort_id = 999999
    else:
        race_id = 999999

    db_session.add(CohortRace(cohort_id=cohort_id, race_id=race_id, selected_count=4, valid_count=10))

    with pytest.raises(IntegrityError):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_distribution() == []


async def test_deleting_cohort_cascades_to_race_counts(
    repository: CohortRaceRepository, db_session: AsyncSession
) -> None:
    await repository.import_counts(parse_counts(CSV_HEADER + b"Study A,White,6,10,0,0\n" + b"Study B,White,2,7,0,0\n"))
    race_repository = RaceRepository(db_session)
    original_ids = await race_repository.get_name_to_id_map()
    await db_session.execute(delete(Cohort).where(Cohort.name == "Study A"))
    await db_session.commit()

    assert await repository.get_cohort_names() == ["Study B"]
    assert await repository.get_distribution() == [RaceDistributionRow("White", 2, 7, 0, 0)]
    assert await repository.get_by_cohort("Study A") == []
    assert await race_repository.get_name_to_id_map() == original_ids
