from collections.abc import Mapping
from typing import TypedDict

from pdataviewer.database.import_utils import (
    read_csv_bytes,
    require_columns,
    required_float,
    required_int,
    required_string,
)

REQUIRED_LONGITUDINAL_COLUMNS = {"months", "cohort", "patientCount", "totalPatientCount"}


class LongitudinalRecord(TypedDict):
    variable: str
    months: float
    cohort_id: int
    patient_count: int
    total_patient_count: int


def parse_longitudinal(csv_data: bytes, variable_name: str, cohort_map: Mapping[str, int]) -> list[LongitudinalRecord]:
    """Validate counts and collapse identical visits, rejecting conflicting duplicates."""
    variable_name = required_string(variable_name, field_name="variable_name")
    dataframe = read_csv_bytes(csv_data, source_name=f"{variable_name} longitudinal measurement CSV")
    require_columns(
        dataframe, REQUIRED_LONGITUDINAL_COLUMNS, source_name=f"{variable_name} longitudinal measurement CSV"
    )

    column_indices = {column: index for index, column in enumerate(dataframe.columns)}

    records: dict[tuple[str, float, int], LongitudinalRecord] = {}

    for row_number, row in enumerate(dataframe.itertuples(index=False, name=None), start=2):
        try:
            cohort_name = required_string(row[column_indices["cohort"]], field_name="cohort")
            cohort_id = cohort_map.get(cohort_name)

            if cohort_id is None:
                continue

            months = required_float(row[column_indices["months"]], field_name="months")
            patient_count = required_int(row[column_indices["patientCount"]], field_name="patientCount", minimum=0)
            total_patient_count = required_int(
                row[column_indices["totalPatientCount"]], field_name="totalPatientCount", minimum=0
            )

            if patient_count > total_patient_count:
                raise ValueError("patientCount cannot exceed totalPatientCount")

            record: LongitudinalRecord = {
                "variable": variable_name,
                "months": months,
                "cohort_id": cohort_id,
                "patient_count": patient_count,
                "total_patient_count": total_patient_count,
            }

            key = (variable_name, months, cohort_id)
            existing = records.get(key)

            if existing is not None and existing != record:
                raise ValueError("conflicting duplicate measurement")

            records[key] = record
        except ValueError as exc:
            raise ValueError(f"Invalid longitudinal measurement at CSV row {row_number}: {exc}") from exc

    return list(records.values())
