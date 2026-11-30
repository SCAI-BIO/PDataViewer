import pytest

from pdataviewer.database.import_utils import required_int


@pytest.mark.parametrize(("value", "expected"), [(0, 0), (10, 10), ("10", 10), (10.0, 10), ("10.0", 10)])
def test_required_int_accepts_valid_values(value: int | float | str, expected: int) -> None:
    assert required_int(value, field_name="count") == expected


@pytest.mark.parametrize("value", [None, "", "invalid", 1.5, float("nan"), float("inf")])
def test_required_int_rejects_invalid_values(value: str | float | None) -> None:
    with pytest.raises(ValueError, match="count"):
        required_int(value, field_name="count")
