import logging

import pytest
import pytest_asyncio
from sqlalchemy import select
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from pdataviewer.database.models import BiomarkerMeasurement, Cohort
from pdataviewer.database.repositories import biomarkers
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.parsers.biomarkers import parse_biomarkers

CSV_HEADER = b"participantNumber,cohort,measurement,diagnosis\n"


@pytest_asyncio.fixture
async def repository(db_session: AsyncSession) -> BiomarkerRepository:
    db_session.add_all(
        [
            Cohort(name="Study A", color="#111111"),
            Cohort(name="Study B", color="#222222"),
            Cohort(name="Study C", color="#333333"),
        ]
    )

    await db_session.commit()
    return BiomarkerRepository(db_session)


async def test_empty_database_returns_empty_results(repository: BiomarkerRepository) -> None:
    assert await repository.get_variables() == []
    assert await repository.get_cohorts_for_variable("Age") == []
    assert await repository.get_diagnoses_by_cohort("Age") == {}
    assert await repository.get_measurement_values("Age", "Study A") == []
    assert await repository.get_measurement_values("Age", "Study A", "PD") == []


async def test_import_measurements_persists_all_fields(
    repository: BiomarkerRepository, db_engine: AsyncEngine
) -> None:
    contents = CSV_HEADER + (b"0, Study A ,60.5, PD \n1,Study A,70,HC\n0,Study B,50,PD\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_biomarkers(contents, " Age ", cohort_map=cohort_map))

    await repository.session.commit()
    async with AsyncSession(db_engine) as verification_session:
        statement = (
            select(
                BiomarkerMeasurement.variable,
                Cohort.name,
                BiomarkerMeasurement.participant_id,
                BiomarkerMeasurement.measurement,
                BiomarkerMeasurement.diagnosis,
            )
            .join(Cohort, BiomarkerMeasurement.cohort_id == Cohort.id)
            .order_by(BiomarkerMeasurement.id)
        )

        result = await verification_session.execute(statement)

        assert [tuple(row) for row in result.all()] == [
            ("Age", "Study A", 0, 60.5, "PD"),
            ("Age", "Study A", 1, 70.0, "HC"),
            ("Age", "Study B", 0, 50.0, "PD"),
        ]


async def test_retrieval_filters_by_variable_cohort_and_diagnosis(repository: BiomarkerRepository) -> None:
    age_contents = CSV_HEADER + (b"0,Study B,50,HC\n0,Study A,70,PD\n1,Study A,60,HC\n2,Study A,70,PD\n")
    score_contents = CSV_HEADER + (b"0,Study A,10,PD\n0,Study C,20,HC\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_biomarkers(score_contents, "Score", cohort_map=cohort_map))
    await repository.import_measurements(parse_biomarkers(age_contents, "Age", cohort_map=cohort_map))

    assert await repository.get_variables() == ["Age", "Score"]
    assert await repository.get_cohorts_for_variable("Age") == ["Study A", "Study B"]
    assert await repository.get_cohorts_for_variable("Score") == ["Study A", "Study C"]
    assert await repository.get_diagnoses_by_cohort("Age") == {"Study A": ["HC", "PD"], "Study B": ["HC"]}
    assert await repository.get_diagnoses_by_cohort("Score") == {"Study A": ["PD"], "Study C": ["HC"]}
    assert await repository.get_measurement_values("Age", "Study A") == [70.0, 60.0, 70.0]
    assert await repository.get_measurement_values("Age", "Study A", "PD") == [70.0, 70.0]
    assert await repository.get_measurement_values("Age", "Study A", "HC") == [60.0]
    assert await repository.get_measurement_values("Score", "Study A") == [10.0]
    assert await repository.get_measurement_values("Age", "Study A", "Unknown") == []
    assert await repository.get_measurement_values("Age", "Study C") == []
    assert await repository.get_measurement_values("Unknown variable", "Study A") == []
    assert await repository.get_cohorts_for_variable("Unknown") == []
    assert await repository.get_diagnoses_by_cohort("Unknown") == {}


async def test_import_measurements_ignores_duplicate_records(
    repository: BiomarkerRepository, db_session: AsyncSession
) -> None:
    original = CSV_HEADER + (b"0,Study A,60,PD\n0,Study A,65,HC\n1,Study A,70,HC\n")
    updated = CSV_HEADER + (b"0,Study A,80,HC\n1,Study A,90,PD\n2,Study A,75,PD\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_biomarkers(original, "Age", cohort_map=cohort_map))

    assert await repository.get_measurement_values("Age", "Study A") == [60.0, 70.0]

    await repository.import_measurements(parse_biomarkers(updated, "Age", cohort_map=cohort_map))

    assert await repository.get_measurement_values("Age", "Study A") == [60.0, 70.0, 75.0]

    statement = select(BiomarkerMeasurement).order_by(BiomarkerMeasurement.participant_id)
    measurements = (await db_session.scalars(statement)).all()

    assert [(record.participant_id, record.measurement, record.diagnosis) for record in measurements] == [
        (0, 60.0, "PD"),
        (1, 70.0, "HC"),
        (2, 75.0, "PD"),
    ]


async def test_import_measurements_skips_invalid_rows(
    repository: BiomarkerRepository, caplog: pytest.LogCaptureFixture
) -> None:
    contents = CSV_HEADER + (
        b"0,Study A,60,PD\n"
        b"1,Unknown Study,70,HC\n"
        b"2,,70,PD\n"
        b"invalid,Study A,70,PD\n"
        b"3,Study A,invalid,PD\n"
        b"4,Study A,70,\n"
        b"5,Study A,0,HC\n"
    )

    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with caplog.at_level(logging.WARNING, logger="pdataviewer.parsers.biomarkers"):
        await repository.import_measurements(parse_biomarkers(contents, "Age", cohort_map=cohort_map))

    assert await repository.get_measurement_values("Age", "Study A") == [60.0, 0.0]
    assert await repository.get_cohorts_for_variable("Age") == ["Study A"]

    warnings = [message for message in caplog.messages if message.startswith("Skipping biomarker CSV row")]

    assert len(warnings) == 4
    assert any("row 4:" in message and "cohort" in message for message in warnings)
    assert any("row 5:" in message and "participantNumber" in message for message in warnings)
    assert any("row 6:" in message and "measurement" in message for message in warnings)
    assert any("row 7:" in message and "diagnosis" in message for message in warnings)


async def test_import_measurements_handles_all_invalid_rows(repository: BiomarkerRepository) -> None:
    contents = CSV_HEADER + (b"0,Unknown Study,60,PD\n1,Study A,invalid,PD\n2,Study B,70,\n")
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_biomarkers(contents, "Age", cohort_map=cohort_map))

    assert await repository.get_variables() == []
    assert await repository.get_cohorts_for_variable("Age") == []


async def test_import_measurements_handles_header_only_csv(repository: BiomarkerRepository) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_biomarkers(CSV_HEADER, "Age", cohort_map=cohort_map))

    assert await repository.get_variables() == []


@pytest.mark.parametrize(
    ("contents", "variable_name", "message"),
    [
        (CSV_HEADER, "", "variable_name"),
        (CSV_HEADER, " ", "variable_name"),
        (b"", "Age", "Age biomarker CSV is empty"),
        (b"participantNumber,cohort,measurement\n0,Study A,60\n", "Age", "missing required columns: diagnosis"),
    ],
)
async def test_import_measurements_rejects_invalid_input(
    repository: BiomarkerRepository, contents: bytes, variable_name: str, message: str
) -> None:
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    with pytest.raises(ValueError, match=message):
        await repository.import_measurements(parse_biomarkers(contents, variable_name, cohort_map=cohort_map))

    assert await repository.get_variables() == []


@pytest.mark.parametrize("row_count", [2, 5])
async def test_import_measurements_processes_batches(
    repository: BiomarkerRepository, monkeypatch: pytest.MonkeyPatch, row_count: int
) -> None:
    monkeypatch.setattr(biomarkers, "BIOMARKER_BATCH_SIZE", 2)
    contents = CSV_HEADER + b"".join(f"{index},Study A,{index + 10},PD\n".encode() for index in range(row_count))
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(parse_biomarkers(contents, "Score", cohort_map=cohort_map))

    assert await repository.get_measurement_values("Score", "Study A") == [
        float(index + 10) for index in range(row_count)
    ]


async def test_import_measurements_rolls_back_all_batches_on_database_error(
    repository: BiomarkerRepository, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(biomarkers, "BIOMARKER_BATCH_SIZE", 2)
    cohort_map = await CohortRepository(repository.session).get_name_to_id_map()
    await repository.import_measurements(
        parse_biomarkers(CSV_HEADER + b"0,Study A,60,PD\n", "Age", cohort_map=cohort_map)
    )
    await db_session.commit()
    contents = CSV_HEADER + (b"1,Study A,65,PD\n2,Study A,70,HC\n2147483648,Study A,75,PD\n")

    with pytest.raises(DataError):
        await repository.import_measurements(parse_biomarkers(contents, "Age", cohort_map=cohort_map))

    await db_session.rollback()
    assert not db_session.in_transaction()
    assert await repository.get_measurement_values("Age", "Study A") == [60.0]

    await repository.import_measurements(
        parse_biomarkers(CSV_HEADER + b"1,Study A,65,PD\n", "Age", cohort_map=cohort_map)
    )

    assert await repository.get_measurement_values("Age", "Study A") == [60.0, 65.0]


async def test_database_rejects_duplicate_participant_cohort_variable(
    repository: BiomarkerRepository, db_session: AsyncSession
) -> None:
    cohort_ids = await CohortRepository(db_session).get_name_to_id_map()

    db_session.add_all(
        [
            BiomarkerMeasurement(
                variable="Age", participant_id=0, cohort_id=cohort_ids["Study A"], measurement=60.0, diagnosis="PD"
            ),
            BiomarkerMeasurement(
                variable="Age", participant_id=0, cohort_id=cohort_ids["Study A"], measurement=70.0, diagnosis="HC"
            ),
        ]
    )

    with pytest.raises(IntegrityError, match="uq_participant_cohort_variable"):
        await db_session.commit()

    await db_session.rollback()

    assert await repository.get_variables() == []
