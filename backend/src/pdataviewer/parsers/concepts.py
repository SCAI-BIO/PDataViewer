from collections.abc import Collection
from dataclasses import dataclass
from typing import Any

from pdataviewer.database.import_utils import (
    MISSING_TOTAL_SCORE,
    is_missing_scalar,
    read_csv_bytes,
    require_columns,
    required_string,
)

DEFAULT_IGNORED_CDM_COLUMNS = frozenset(
    {"Feature", "CURIE", "Definition", "Synonyms", "OMOP", "UMLS", "UK Biobank", "Rank"}
)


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


def parse_cdm(
    csv_data: bytes, modality: str, cohort_names: Collection[str], columns_to_ignore: Collection[str] | None = None
) -> ParsedCDM:
    """Keep all reference terms, but only map columns for registered cohorts."""
    modality = required_string(modality, field_name="modality")
    dataframe = read_csv_bytes(csv_data, source_name=f"{modality} CDM CSV", dtype=str)
    require_columns(dataframe, {"Feature"}, source_name=f"{modality} CDM CSV")
    ignored = DEFAULT_IGNORED_CDM_COLUMNS if columns_to_ignore is None else set(columns_to_ignore)
    columns = [(i, name) for i, name in enumerate(dataframe.columns) if name not in ignored and name in cohort_names]
    feature_index = list(dataframe.columns).index("Feature")
    variables: dict[str, None] = {}
    mappings: set[RawMapping] = set()
    for row in dataframe.itertuples(index=False, name=None):
        value = row[feature_index]
        if is_missing_scalar(value):
            continue
        variable = str(value).strip()
        if not variable:
            continue
        variables[variable] = None
        for index, name in columns:
            for target in _split_mapping_values(row[index]):
                mappings.add(RawMapping(variable, name, target))
    return ParsedCDM(modality, list(variables), mappings)


def _split_mapping_values(value: Any) -> list[str]:
    if is_missing_scalar(value):
        return []

    parts = (part.strip() for part in str(value).split(","))
    return list(dict.fromkeys(part for part in parts if part and part.casefold() != MISSING_TOTAL_SCORE.casefold()))
