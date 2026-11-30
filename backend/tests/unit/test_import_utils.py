import pandas as pd
import pytest
from pandas.testing import assert_frame_equal

from pdataviewer.database.import_utils import (
    is_missing_scalar,
    optional_int,
    optional_string,
    read_csv_bytes,
    require_columns,
    required_float,
    required_int,
    required_string,
)


@pytest.mark.parametrize("value", [None, pd.NA, float("nan"), pd.NaT])
def test_is_missing_scalar(value):
    assert is_missing_scalar(value) is True


@pytest.mark.parametrize("value", [0, False, "", "NA", 1.5])
def test_is_missing_scalar_preserves_present_values(value):
    assert is_missing_scalar(value) is False


def test_read_csv_bytes_parses_data():
    actual = read_csv_bytes(b"cohort,count\nA,2\nB,3\n", source_name="metadata")
    expected = pd.DataFrame({"cohort": ["A", "B"], "count": [2, 3]})
    assert_frame_equal(actual, expected)


def test_read_csv_bytes_forwards_parser_options():
    actual = read_csv_bytes(b"cohort;count\nA;2\n", source_name="metadata", sep=";")
    assert actual.to_dict(orient="records") == [{"cohort": "A", "count": 2}]


@pytest.mark.parametrize("contents", [b"", b"\n", b'a,b\n1,"unterminated\n', b"a\n\xff\n"])
def test_read_csv_bytes_rejects_invalid_data(contents):
    with pytest.raises(ValueError, match="metadata"):
        read_csv_bytes(contents, source_name="metadata")


def test_require_columns_accepts_extra_columns():
    require_columns(pd.DataFrame(columns=["a", "b", "extra"]), {"a", "b"}, source_name="metadata")


def test_require_columns_reports_sorted_missing_columns():
    with pytest.raises(ValueError, match="metadata is missing required columns: a, z"):
        require_columns(pd.DataFrame(columns=["b"]), {"z", "a", "b"}, source_name="metadata")


@pytest.mark.parametrize(("value", "expected"), [(" A ", "A"), (0, "0"), ("0", "0")])
def test_required_string_accepts_valid_values(value, expected):
    assert required_string(value, field_name="cohort") == expected


@pytest.mark.parametrize("value", [None, pd.NA, float("nan"), "", " "])
def test_required_string_rejects_empty_or_missing_values(value):
    with pytest.raises(ValueError, match="cohort"):
        required_string(value, field_name="cohort")


@pytest.mark.parametrize(("value", "expected"), [(None, None), (pd.NA, None), (" ", None), (" A ", "A"), (0, "0")])
def test_optional_string(value, expected):
    assert optional_string(value) == expected


@pytest.mark.parametrize(("value", "expected"), [(0, 0), (10, 10), ("10", 10), (10.0, 10), ("10.0", 10), (-5, -5)])
def test_required_int_accepts_valid_values(value: int | float | str, expected: int) -> None:
    assert required_int(value, field_name="count") == expected


@pytest.mark.parametrize("value", [None, "", "invalid", 1.5, float("nan"), float("inf"), "-inf"])
def test_required_int_rejects_invalid_values(value: str | float | None) -> None:
    with pytest.raises(ValueError, match="count"):
        required_int(value, field_name="count")


@pytest.mark.parametrize("value", [None, pd.NA, float("nan")])
def test_optional_int_accepts_missing_values(value):
    assert optional_int(value, field_name="count") is None


def test_optional_int_parses_present_values():
    assert optional_int("12.0", field_name="count") == 12


def test_optional_int_rejects_fractional_values():
    with pytest.raises(ValueError, match="count"):
        optional_int("1.5", field_name="count")


@pytest.mark.parametrize(("value", "expected"), [(0, 0.0), (1.25, 1.25), ("-2.5", -2.5), ("1e2", 100.0)])
def test_required_float_accepts_finite_values(value, expected):
    assert required_float(value, field_name="measurement") == pytest.approx(expected)


@pytest.mark.parametrize("value", [None, pd.NA, "", "invalid", "NaN", float("inf"), float("-inf")])
def test_required_float_rejects_invalid_values(value):
    with pytest.raises(ValueError, match="measurement"):
        required_float(value, field_name="measurement")
