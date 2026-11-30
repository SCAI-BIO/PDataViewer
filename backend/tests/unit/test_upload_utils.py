from io import BytesIO
from zipfile import ZipFile

import pytest

from pdataviewer.api.upload_utils import get_csv_members, get_file_suffix, get_variable_name


@pytest.mark.parametrize(
    ("filename, expected"),
    [
        ("Age.csv", ".csv"),
        ("Age.CSV", ".csv"),
        ("nested/measurements.ZIP", ".zip"),
        (r"folder\Age.CSV", ".csv"),
        ("Age.csv.zip", ".zip"),
        ("README", ""),
        ("", ""),
    ],
)
def test_get_file_suffix(filename, expected):
    assert get_file_suffix(filename) == expected


@pytest.mark.parametrize(
    ("filename", "expected"),
    [
        ("Age.csv", "Age"),
        ("nested/UPDRS III.CSV", "UPDRS III"),
        (r"nested\Age.csv", "Age"),
        (" Age .csv", "Age"),
        ("score.v2.csv", "score.v2"),
    ],
)
def test_get_variable_name(filename, expected):
    assert get_variable_name(filename) == expected


@pytest.mark.parametrize("filename", ["", " ", " .csv", "/"])
def test_get_variable_name_rejects_empty_names(filename):
    with pytest.raises(ValueError, match="variable name"):
        get_variable_name(filename)


def test_get_csv_members_ignores_non_csv_files_and_directories():
    buffer = BytesIO()

    with ZipFile(buffer, "w") as archive:
        archive.writestr("Age.csv", "a\n\1\n")
        archive.writestr("nested/Sex.CSV", "a\n2\n")
        archive.writestr("README.md", "documentation")
        archive.writestr("directory.csv/", "")

    with ZipFile(buffer) as archive:
        assert [member.filename for member in get_csv_members(archive)] == ["Age.csv", "nested/Sex.CSV"]
