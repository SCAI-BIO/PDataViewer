from dataclasses import dataclass
from typing import NamedTuple, TypedDict


class CohortImportRecord(TypedDict):
    name: str
    participants: int | None
    control_participants: int | None
    prodromal_participants: int | None
    pd_participants: int | None
    longitudinal_participants: int | None
    follow_up_interval: str | None
    location: str | None
    doi: str | None
    link: str | None
    color: str


class BiomarkerImportRecord(TypedDict):
    variable: str
    participant_id: int
    cohort_id: int
    measurement: float
    diagnosis: str


class LongitudinalImportRecord(TypedDict):
    variable: str
    months: float
    cohort_id: int
    patient_count: int
    total_patient_count: int


RACE_COUNT_COLUMNS = (
    "selected_count",
    "valid_count",
    "unknown_count",
    "missing_count",
)


class RaceCountImportRecord(NamedTuple):
    row_number: int
    cohort_name: str
    race_name: str
    counts: dict[str, int]


@dataclass(frozen=True, slots=True)
class RawMapping:
    """A validated mapping before database identifiers are resolved."""

    cdm_variable: str
    cohort_name: str
    cohort_variable: str


@dataclass(frozen=True, slots=True)
class ParsedCDM:
    modality: str
    variables: list[str]
    mappings: set[RawMapping]
