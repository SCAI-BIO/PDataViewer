import numpy as np
import pandas as pd
import pytest

from pdataviewer.preprocessing.common import (
    first_mapping_term,
    is_missing_scalar,
    load_cdm_mappings,
    require_columns,
    sanitize_filename,
    to_python_scalar,
)


@pytest.mark.parametrize(
    ("value", "expected"), [(None, None), (pd.NA, None), (" ", None), ("age", "age"), (" age, alternate_age ", "age")]
)
def test_first_mapping_term(value, expected):
    assert first_mapping_term(value) == expected


@pytest.mark.parametrize(
    ("value", "expected"), [(np.int64(4), 4), (np.float64(1.25), 1.25), (np.bool_(True), True), ("PD", "PD")]
)
def test_to_python_scalar_converts_numpy_values(value, expected):
    actual = to_python_scalar(value)

    assert actual == expected
    assert type(actual) is type(expected)


def test_to_python_scalar_falls_back_to_string():
    assert to_python_scalar(pd.Timestamp("2026-01-01")) == "2026-01-01 00:00:00"


def test_missing_scalar():
    assert is_missing_scalar(pd.NA)
    assert not is_missing_scalar(0)


@pytest.mark.parametrize(
    ("value", "expected"), [(" Age ", "Age"), ("A/B:C?", "A-B-C-"), (r"A\B", "A-B"), ("Score...", "Score")]
)
def test_sanitize_filename(value, expected):
    assert sanitize_filename(value) == expected


@pytest.mark.parametrize("value", ["", " ", "..."])
def test_sanitize_filename_rejects_empty_result(value):
    with pytest.raises(ValueError, match="valid filename"):
        sanitize_filename(value)


def test_require_columns_rejects_missing_columns():
    with pytest.raises(ValueError, match="CDM is missing required columns: Rank"):
        require_columns(pd.DataFrame(columns=["Feature"]), {"Feature", "Rank"}, "CDM")


def test_load_cdm_mappings_combines_files_and_normalizes_missing_values(tmp_path):
    (tmp_path / "Clinical.csv").write_text(
        "Feature,Rank,Cohort A,Definition\nUPDRS,2,No total score., Motor score\n", encoding="utf-8"
    )

    (tmp_path / "Demographics.csv").write_text(
        "Feature,Rank,Cohort A,CURIE,Synonyms\nAge,2,age,C:1,Years\n", encoding="utf-8"
    )
    result = load_cdm_mappings(tmp_path)

    assert result["Feature"].tolist() == ["UPDRS", "Age"]
    assert set(result.columns) == {"Feature", "Rank", "Cohort A"}
    assert pd.isna(result.loc[0, "Cohort A"])
    assert result.loc[1, "Cohort A"] == "age"


def test_load_cdm_mappings_preserves_numeric_looking_identifiers(tmp_path):
    (tmp_path / "Clinical.csv").write_text("Feature,Rank,Study A\n007,2,00123\n7,2,123\n", encoding="utf-8")
    result = load_cdm_mappings(tmp_path)

    assert list(zip(result["Feature"], result["Study A"], strict=True)) == [("007", "00123"), ("7", "123")]


def test_load_cdm_mappings_rejects_empty_directories(tmp_path):
    with pytest.raises(FileNotFoundError, match="No CDM CSV files"):
        load_cdm_mappings(tmp_path)
