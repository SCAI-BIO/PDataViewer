from pdataviewer.import_records import RACE_COUNT_COLUMNS, RaceCountImportRecord
from pdataviewer.import_utils import (
    read_csv_bytes,
    require_columns,
    required_int,
    required_string,
)

REQUIRED_RACE_COLUMNS = {"cohort", "race", *RACE_COUNT_COLUMNS}


def parse_counts(csv_data: bytes) -> list[RaceCountImportRecord]:
    """Parse and validate cohort race CSV records."""
    dataframe = read_csv_bytes(csv_data, source_name="cohort race CSV")
    require_columns(dataframe, REQUIRED_RACE_COLUMNS, source_name="cohort race CSV")

    column_indices = {column: index for index, column in enumerate(dataframe.columns)}
    records: list[RaceCountImportRecord] = []
    seen: set[tuple[str, str]] = set()

    for row_number, row in enumerate(dataframe.itertuples(index=False, name=None), start=2):
        try:
            cohort_name = required_string(row[column_indices["cohort"]], field_name="cohort")
            race_name = required_string(row[column_indices["race"]], field_name="race")

            counts = {
                field: required_int(row[column_indices[field]], field_name=field) for field in RACE_COUNT_COLUMNS
            }

            if any(value < 0 for value in counts.values()):
                raise ValueError("Counts must be nonnegative")

            if counts["selected_count"] > counts["valid_count"]:
                raise ValueError("selected_count cannot exceed valid_count")

            key = (cohort_name, race_name)
            if key in seen:
                raise ValueError(f"Duplicate cohort/race: {cohort_name}/{race_name}")

            seen.add(key)
            records.append(RaceCountImportRecord(row_number, cohort_name, race_name, counts))

        except ValueError as exc:
            raise ValueError(f"Invalid cohort race CSV at row {row_number}: {exc}") from exc

    return records
