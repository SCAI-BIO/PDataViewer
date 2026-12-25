from typing import TypedDict

from pdataviewer.database.import_utils import (
    optional_int,
    optional_string,
    read_csv_bytes,
    require_columns,
    required_string,
)

REQUIRED_METADATA_COLUMNS = {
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
}


class CohortRecord(TypedDict):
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


def parse_metadata(csv_data: bytes) -> list[CohortRecord]:
    """Validate metadata columns and normalize optional cohort fields."""
    dataframe = read_csv_bytes(csv_data, source_name="cohort metadata CSV")
    require_columns(dataframe, REQUIRED_METADATA_COLUMNS, source_name="cohort metadata CSV")
    column_indices = {column: index for index, column in enumerate(dataframe.columns)}
    cohorts_data: list[CohortRecord] = []

    for row_number, row in enumerate(dataframe.itertuples(index=False, name=None), start=2):
        try:
            cohorts_data.append(
                {
                    "name": required_string(row[column_indices["cohort"]], field_name="cohort"),
                    "participants": optional_int(
                        row[column_indices["participants"]], field_name="participants", minimum=0
                    ),
                    "control_participants": optional_int(
                        row[column_indices["healthyControls"]], field_name="healthyControls", minimum=0
                    ),
                    "prodromal_participants": optional_int(
                        row[column_indices["prodromalPatients"]], field_name="prodromalPatients", minimum=0
                    ),
                    "pd_participants": optional_int(
                        row[column_indices["pdPatients"]], field_name="pdPatients", minimum=0
                    ),
                    "longitudinal_participants": optional_int(
                        row[column_indices["longitudinalPatients"]], field_name="longitudinalPatients", minimum=0
                    ),
                    "follow_up_interval": optional_string(row[column_indices["followUpInterval"]]),
                    "location": optional_string(row[column_indices["location"]]),
                    "doi": optional_string(row[column_indices["doi"]]),
                    "link": optional_string(row[column_indices["link"]]),
                    "color": required_string(row[column_indices["color"]], field_name="color"),
                }
            )
        except ValueError as exc:
            raise ValueError(f"Invalid cohort metadata at CSV row {row_number}: {exc}") from exc

    return cohorts_data
