import pytest
from pydantic import ValidationError

from pdataviewer.api.schemas import CohortMetadata, LongitudinalData


@pytest.mark.parametrize(
    "field",
    ["participants", "controlParticipants", "prodromalParticipants", "pdParticipants", "longitudinalParticipants"],
)
def test_cohort_metadata_rejects_negative_counts(field: str) -> None:
    metadata = {
        "participants": 0,
        "controlParticipants": None,
        "prodromalParticipants": None,
        "pdParticipants": None,
        "longitudinalParticipants": None,
        "followUpInterval": None,
        "location": None,
        "doi": None,
        "link": None,
        "color": "#123456",
    }
    metadata[field] = -1

    with pytest.raises(ValidationError) as exc:
        CohortMetadata.model_validate(metadata)

    assert [error["loc"] for error in exc.value.errors()] == [(field,)]


@pytest.mark.parametrize(
    ("observed", "total", "message"),
    [
        (-1, 10, "patient_count"),
        (0, -1, "total_patient_count"),
        (12, 10, "patientCount cannot exceed totalPatientCount"),
    ],
)
def test_longitudinal_data_rejects_invalid_counts(observed: int, total: int, message: str) -> None:
    with pytest.raises(ValidationError, match=message):
        LongitudinalData(months=0, cohort="Study A", patient_count=observed, total_patient_count=total)


def test_longitudinal_data_accepts_zero_total() -> None:
    visit = LongitudinalData(months=0, cohort="Study A", patient_count=0, total_patient_count=0)
    assert visit.model_dump()["totalPatientCount"] == 0
