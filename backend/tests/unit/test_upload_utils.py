import stat
from io import BytesIO
from zipfile import ZipFile, ZipInfo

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
        ("folder.csv/", ""),
        ("folder.csv\\", ""),
        ("folder.csv/.", ""),
        (".csv", ""),
        (".hidden.CSV", ".csv"),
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
        (".hidden.CSV", ".hidden"),
    ],
)
def test_get_variable_name(filename, expected):
    assert get_variable_name(filename) == expected


@pytest.mark.parametrize(
    "filename",
    ["", " ", " .csv", "/", "folder.csv/", "folder.csv\\", "folder.csv/.", "folder/..", " . .csv", " .. .csv"],
)
def test_get_variable_name_rejects_empty_names(filename):
    with pytest.raises(ValueError, match="variable name"):
        get_variable_name(filename)


def test_get_csv_members_ignores_non_csv_files_and_directories():
    buffer = BytesIO()

    with ZipFile(buffer, "w") as archive:
        archive.writestr("Age.csv", "a\n1\n")
        archive.writestr("nested/Sex.CSV", "a\n2\n")
        archive.writestr("README.md", "documentation")
        archive.writestr("directory.csv/", "")

    with ZipFile(buffer) as archive:
        assert [member.filename for member in get_csv_members(archive)] == ["Age.csv", "nested/Sex.CSV"]


def test_get_csv_members_respects_file_attributes_and_preserves_archive_order():
    entries = [
        ("Z.csv", 3, (stat.S_IFREG | 0o644) << 16),
        ("Unix directory.csv", 3, stat.S_IFDIR << 16),
        ("Link.csv", 3, stat.S_IFLNK << 16),
        ("Pipe.csv", 3, stat.S_IFIFO << 16),
        ("Permissions only.csv", 3, 0o600 << 16),
        ("DOS directory.csv", 0, stat.FILE_ATTRIBUTE_DIRECTORY),
        ("A.csv", 0, stat.FILE_ATTRIBUTE_ARCHIVE),
    ]
    buffer = BytesIO()
    with ZipFile(buffer, "w") as archive:
        for name, creator, attributes in entries:
            member = ZipInfo(name)
            member.create_system = creator
            member.external_attr = attributes
            archive.writestr(member, b"")

    with ZipFile(buffer) as archive:
        assert [member.filename for member in get_csv_members(archive)] == ["Z.csv", "Permissions only.csv", "A.csv"]
