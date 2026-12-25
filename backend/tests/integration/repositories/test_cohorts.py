from csv import DictWriter
from io import StringIO

import pytest
from sqlalchemy.exc import DataError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.database.models import Cohort, LongitudinalMeasurement
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.parsers.cohorts import parse_metadata

METADATA_COLUMNS: tuple[str, ...] = (
    "cohort",
    "participants",
    "healthyControls",
    "prodromalPatients",
    "pdPatients",
    "longitudinalPatients",
    "followUpInterval",
    "location",
    "doi",
    "link",
    "color",
)


def make_metadata_csv(*rows: dict[str, str]) -> bytes:
    buffer = StringIO()
    writer: DictWriter[str] = DictWriter(buffer, fieldnames=METADATA_COLUMNS)
    writer.writeheader()
    writer.writerows(rows)
    return buffer.getvalue().encode("utf-8")


@pytest.fixture
def repository(db_session: AsyncSession) -> CohortRepository:
    return CohortRepository(db_session)


async def test_empty_database_returns_empty_results(repository: CohortRepository) -> None:
    assert await repository.get_all() == []
    assert await repository.get_names() == []
    assert await repository.get_name_to_id_map() == {}
    assert await repository.get_longitudinal_cohort_ids() == set()


async def test_import_metadata_persists_all_fields(repository: CohortRepository, db_engine: AsyncEngine) -> None:
    contents = make_metadata_csv(
        {
            "cohort": " Study A ",
            "participants": "100",
            "healthyControls": "20",
            "prodromalPatients": "10",
            "pdPatients": "70",
            "longitudinalPatients": "80",
            "followUpInterval": " 12 months ",
            "location": " Germany ",
            "doi": "10.0000/example",
            "link": "https://example.test",
            "color": " #123456 ",
        }
    )

    await repository.import_metadata(parse_metadata(contents))

    await repository.session.commit()
    async with AsyncSession(db_engine) as verification_session:
        verification_repository = CohortRepository(verification_session)
        cohorts = await verification_repository.get_all()

        assert len(cohorts) == 1

        cohort = cohorts[0]

        assert cohort.name == "Study A"
        assert cohort.participants == 100
        assert cohort.control_participants == 20
        assert cohort.prodromal_participants == 10
        assert cohort.pd_participants == 70
        assert cohort.longitudinal_participants == 80
        assert cohort.follow_up_interval == "12 months"
        assert cohort.location == "Germany"
        assert cohort.doi == "10.0000/example"
        assert cohort.link == "https://example.test"
        assert cohort.color == "#123456"


async def test_cohort_retrieval_returns_sorted_names_and_identifiers(repository: CohortRepository) -> None:
    await repository.import_metadata(
        parse_metadata(
            make_metadata_csv(
                {"cohort": "Study C", "color": "#111111"},
                {"cohort": "Study A", "color": "#222222"},
                {"cohort": "Study B", "color": "#333333"},
            )
        )
    )

    cohorts = await repository.get_all()

    assert [cohort.name for cohort in cohorts] == ["Study A", "Study B", "Study C"]
    assert await repository.get_names() == ["Study A", "Study B", "Study C"]
    assert await repository.get_name_to_id_map() == {cohort.name: cohort.id for cohort in cohorts}
    assert len({cohort.id for cohort in cohorts}) == 3


async def test_import_metadata_accepts_missing_optional_fields(repository: CohortRepository) -> None:
    await repository.import_metadata(parse_metadata(make_metadata_csv({"cohort": "Study A", "color": "#123456"})))
    cohorts = await repository.get_all()

    assert len(cohorts) == 1

    cohort = cohorts[0]

    assert cohort.name == "Study A"
    assert cohort.color == "#123456"
    assert cohort.participants is None
    assert cohort.control_participants is None
    assert cohort.prodromal_participants is None
    assert cohort.pd_participants is None
    assert cohort.longitudinal_participants is None
    assert cohort.follow_up_interval is None
    assert cohort.location is None
    assert cohort.doi is None
    assert cohort.link is None


async def test_import_metadata_ignores_existing_cohorts(repository: CohortRepository) -> None:
    original = make_metadata_csv({"cohort": "Study A", "participants": "100", "color": "#123456"})
    updated = make_metadata_csv({"cohort": "Study A", "participants": "200", "color": "#654321"})
    await repository.import_metadata(parse_metadata(original))
    original_id = (await repository.get_all())[0].id
    await repository.import_metadata(parse_metadata(updated))
    cohorts = await repository.get_all()

    assert len(cohorts) == 1
    assert cohorts[0].id == original_id
    assert cohorts[0].participants == 100
    assert cohorts[0].color == "#123456"


async def test_import_metadata_ignores_duplicate_rows(repository: CohortRepository) -> None:
    await repository.import_metadata(
        parse_metadata(
            make_metadata_csv(
                {"cohort": "Study A", "participants": "100", "color": "#123456"},
                {"cohort": "Study A", "participants": "200", "color": "#654321"},
            )
        )
    )

    cohorts = await repository.get_all()

    assert len(cohorts) == 1
    assert cohorts[0].participants == 100
    assert cohorts[0].color == "#123456"


async def test_import_metadata_handles_header_only_csv(repository: CohortRepository) -> None:
    await repository.import_metadata(parse_metadata(make_metadata_csv()))

    assert await repository.get_all() == []


@pytest.mark.parametrize(
    ("contents", "message"),
    [(b"", "cohort metadata CSV is empty"), (b"cohort,color\nStudy A,#123456\n", "missing required columns")],
)
async def test_import_metadata_rejects_invalid_csv(
    repository: CohortRepository, contents: bytes, message: str
) -> None:
    with pytest.raises(ValueError, match=message):
        await repository.import_metadata(parse_metadata(contents))

    assert await repository.get_all() == []


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("cohort", ""),
        ("color", " "),
        ("participants", "invalid"),
        ("healthyControls", "1.5"),
        ("prodromalPatients", "invalid"),
        ("pdPatients", "invalid"),
        ("longitudinalPatients", "invalid"),
    ],
)
async def test_import_metadata_rejects_invalid_rows_atomically(
    repository: CohortRepository, field: str, value: str
) -> None:
    valid_row = {"cohort": "Study A", "participants": "100", "color": "#123456"}
    invalid_row = {"cohort": "Study B", "color": "#654321"} | {field: value}
    contents = make_metadata_csv(valid_row, invalid_row)

    with pytest.raises(ValueError, match=rf"CSV row 3: {field}"):
        await repository.import_metadata(parse_metadata(contents))

    assert await repository.get_all() == []


async def test_get_longitudinal_cohort_ids_returns_distinct_cohorts(
    repository: CohortRepository, db_session: AsyncSession
) -> None:
    cohort_a = Cohort(name="Study A", color="#111111")
    cohort_b = Cohort(name="Study B", color="#222222")
    cohort_c = Cohort(name="Study C", color="#333333", longitudinal_participants=100)
    db_session.add_all([cohort_a, cohort_b, cohort_c])
    await db_session.flush()

    db_session.add_all(
        [
            LongitudinalMeasurement(
                variable="Age", months=0, cohort_id=cohort_a.id, patient_count=100, total_patient_count=100
            ),
            LongitudinalMeasurement(
                variable="Age", months=12, cohort_id=cohort_a.id, patient_count=80, total_patient_count=100
            ),
            LongitudinalMeasurement(
                variable="Score", months=0, cohort_id=cohort_b.id, patient_count=50, total_patient_count=50
            ),
        ]
    )

    await db_session.commit()

    assert await repository.get_longitudinal_cohort_ids() == {cohort_a.id, cohort_b.id}


async def test_import_metadata_rolls_back_database_errors(
    repository: CohortRepository, db_session: AsyncSession
) -> None:
    contents = make_metadata_csv(
        {"cohort": "Study A", "color": "#123456"}, {"cohort": "Study B", "color": "#654321", "doi": "x" * 256}
    )

    with pytest.raises(DataError):
        await repository.import_metadata(parse_metadata(contents))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_all() == []

    await repository.import_metadata(parse_metadata(make_metadata_csv({"cohort": "Study C", "color": "#abcdef"})))

    assert await repository.get_names() == ["Study C"]
