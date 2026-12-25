import logging
from collections.abc import Iterator, Mapping
from typing import TypedDict

from pdataviewer.database.import_utils import (
    read_csv_bytes,
    require_columns,
    required_float,
    required_int,
    required_string,
)

REQUIRED_BIOMARKER_COLUMNS = {"participantNumber", "cohort", "measurement", "diagnosis"}
LOGGER = logging.getLogger(__name__)


class BiomarkerRecord(TypedDict):
    variable: str
    participant_id: int
    cohort_id: int
    measurement: float
    diagnosis: str


def parse_biomarkers(csv_data: bytes, variable_name: str, cohort_map: Mapping[str, int]) -> Iterator[BiomarkerRecord]:
    """Yield valid records, skipping unknown cohorts and logging malformed rows."""
    variable_name = required_string(variable_name, field_name="variable_name")

    dataframe = read_csv_bytes(csv_data, source_name=f"{variable_name} biomarker CSV")
    require_columns(dataframe, REQUIRED_BIOMARKER_COLUMNS, source_name=f"{variable_name} biomarker CSV")
    column_indices = {column: index for index, column in enumerate(dataframe.columns)}

    for row_number, row in enumerate(dataframe.itertuples(index=False, name=None), start=2):
        try:
            cohort_name = required_string(row[column_indices["cohort"]], field_name="cohort")
            cohort_id = cohort_map.get(cohort_name)

            if cohort_id is None:
                continue

            yield {
                "variable": variable_name,
                "participant_id": required_int(
                    row[column_indices["participantNumber"]], field_name="participantNumber"
                ),
                "cohort_id": cohort_id,
                "measurement": required_float(row[column_indices["measurement"]], field_name="measurement"),
                "diagnosis": required_string(row[column_indices["diagnosis"]], field_name="diagnosis"),
            }
        except ValueError as error:
            LOGGER.warning("Skipping biomarker CSV row %s: %s", row_number, error)
