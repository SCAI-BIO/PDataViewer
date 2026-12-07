from enum import StrEnum
from typing import Self

from pydantic import BaseModel, ConfigDict, NonNegativeInt, model_validator
from pydantic.alias_generators import to_camel


class APIModel(BaseModel):
    """Base model for API schemas using camelCase JSON fields."""

    model_config = ConfigDict(
        alias_generator=to_camel, validate_by_name=True, serialize_by_alias=True, from_attributes=True
    )


class CohortMetadata(APIModel):
    """Metadata describing the participants and provenance of a cohort."""

    participants: NonNegativeInt | None
    control_participants: NonNegativeInt | None
    prodromal_participants: NonNegativeInt | None
    pd_participants: NonNegativeInt | None
    longitudinal_participants: NonNegativeInt | None
    follow_up_interval: str | None
    location: str | None
    doi: str | None
    link: str | None
    color: str
    longitudinal_data_available: bool = False


class LongitudinalData(APIModel):
    """Participant availability for a variable at one cohort visit."""

    months: float
    cohort: str
    patient_count: NonNegativeInt
    total_patient_count: NonNegativeInt

    @model_validator(mode="after")
    def validate_patient_counts(self) -> Self:
        if self.patient_count > self.total_patient_count:
            raise ValueError("patientCount cannot exceed totalPatientCount")
        return self


class ChordNode(APIModel):
    """One variable node in a chord diagram."""

    name: str
    group: str


class ChordLink(APIModel):
    """An undirected connection between two cohort-specific variables."""

    source: ChordNode
    target: ChordNode


class ChordDiagramData(APIModel):
    """Nodes and links required to render a chord diagram."""

    nodes: list[ChordNode]
    links: list[ChordLink]


class RankedCohort(APIModel):
    """A cohort ranked by availability of requested variables."""

    cohort: str
    found: str
    missing: list[str]


class RaceDistributionData(APIModel):
    """Aggregated race selections across cohorts."""

    name: str
    value: int
    valid_count: int
    unknown_count: int
    missing_count: int


class CohortRaceData(APIModel):
    """Race response counts for an individual cohort."""

    name: str
    selected_count: int
    valid_count: int
    unknown_count: int
    missing_count: int


class MessageResponse(APIModel):
    """A response containing a human-readable status message."""

    message: str


class UploadType(StrEnum):
    """Supported database import categories."""

    LONGITUDINAL = "longitudinal"
    BIOMARKERS = "biomarkers"
    METADATA = "metadata"
    CDM = "cdm"
    RACE = "race"
