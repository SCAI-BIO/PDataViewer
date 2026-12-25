import pytest

from pdataviewer.import_records import RawMapping
from pdataviewer.parsers.biomarkers import parse_biomarkers
from pdataviewer.parsers.cohort_race import parse_counts
from pdataviewer.parsers.cohorts import parse_metadata
from pdataviewer.parsers.concepts import parse_cdm
from pdataviewer.parsers.longitudinal import parse_longitudinal

COHORTS = {"Study A": 17}
METADATA = (
    b"cohort,participants,healthyControls,prodromalPatients,pdPatients,"
    b"longitudinalPatients,followUpInterval,location,doi,link,color\n"
)
VISITS = b"months,cohort,patientCount,totalPatientCount\n"
RACES = b"cohort,race,selected_count,valid_count,unknown_count,missing_count\n"
BIOMARKERS = b"participantNumber,cohort,measurement,diagnosis\n"


def test_metadata_preserves_zero_and_distinguishes_empty_fields():
    (record,) = parse_metadata(METADATA + b" Study A ,5,0,,5,,, Germany ,,,#abcdef\n")
    assert record["name"] == "Study A"
    assert record["control_participants"] == 0
    assert record["prodromal_participants"] is None
    assert record["location"] == "Germany"
    assert record["doi"] is None


def test_metadata_rejects_fractional_participant_counts():
    with pytest.raises(ValueError, match="CSV row 2: participants must be an integer"):
        parse_metadata(METADATA + b"Study A,2.5,,,,,,,,,#abcdef\n")


def test_cdm_ignores_new_columns_and_retains_unmapped_terms():
    data = (
        b"Feature,Study A,Future cohort,Definition\n"
        b' Age ," age_a, age_a, age_b, No total score.",age_future,Age definition\n'
        b"Age,age_a,,\nScore,NO TOTAL SCORE.,score_future,\n,ignored,,\n"
    )
    parsed = parse_cdm(data, " Clinical ", {"Study A", "Definition"})
    assert parsed.modality == "Clinical"
    assert parsed.variables == ["Age", "Score"]
    assert parsed.mappings == {RawMapping("Age", "Study A", target) for target in ("age_a", "age_b")}


def test_cdm_uses_custom_exclusions_and_preserves_leading_zeroes():
    parsed = parse_cdm(
        b"Feature,Study A,Study B\nAge,001,002\n", "Clinical", {"Study A", "Study B"}, columns_to_ignore={"Study B"}
    )
    assert parsed.mappings == {RawMapping("Age", "Study A", "001")}


def test_cdm_without_registered_cohorts_still_returns_reference_terms():
    parsed = parse_cdm(b"Feature,Study A\nAge,age_a\n", "Clinical", set())
    assert parsed.variables == ["Age"]
    assert not parsed.mappings


def test_biomarkers_skip_invalid_and_unregistered_rows(caplog: pytest.LogCaptureFixture):
    rows = BIOMARKERS + b"0,Unknown,70,HC\n1,Study A,invalid,PD\n2,Study A,1.5, PD \n"
    records = parse_biomarkers(rows, " Score ", COHORTS)
    assert iter(records) is records
    assert list(records) == [
        {"variable": "Score", "participant_id": 2, "cohort_id": 17, "measurement": 1.5, "diagnosis": "PD"}
    ]
    assert "Skipping biomarker CSV row 3: measurement" in caplog.text
    assert len(caplog.records) == 1


def test_longitudinal_collapses_matching_visits_and_skips_unknown_cohorts():
    data = VISITS + b"0,Study A,1,2\n0,Unknown,3,2\n0,Study A,1,2\n"
    assert parse_longitudinal(data, " Age ", COHORTS) == [
        {"variable": "Age", "cohort_id": 17, "months": 0.0, "patient_count": 1, "total_patient_count": 2}
    ]


@pytest.mark.parametrize(
    ("row", "message"),
    [
        (b"0,Study A,2,2\n", "conflicting duplicate measurement"),
        (b"6,Study A,3,2\n", "patientCount cannot exceed totalPatientCount"),
    ],
)
def test_longitudinal_reports_invalid_row(row: bytes, message: str):
    with pytest.raises(ValueError, match=f"CSV row 3: {message}"):
        parse_longitudinal(VISITS + b"0,Study A,1,2\n" + row, "Age", COHORTS)


def test_race_counts_retain_source_row_for_cohort_resolution():
    (record,) = parse_counts(RACES + b" Study A , White ,1,3,1,0\n")
    assert (record.row_number, record.cohort_name, record.race_name) == (2, "Study A", "White")
    assert record.counts == {"selected_count": 1, "valid_count": 3, "unknown_count": 1, "missing_count": 0}


def test_race_counts_reject_duplicate_pairs_after_trimming():
    with pytest.raises(ValueError, match="row 3: Duplicate cohort/race"):
        parse_counts(RACES + b"Study A,White,1,3,0,0\n Study A , White ,2,3,0,0\n")
