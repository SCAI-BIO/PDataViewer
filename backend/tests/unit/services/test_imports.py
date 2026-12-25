from io import BytesIO
from typing import cast
from unittest.mock import AsyncMock, MagicMock, create_autospec
from zipfile import BadZipFile, ZipFile, ZipInfo

import pytest

from pdataviewer.api.schemas import UploadType
from pdataviewer.api.services import imports
from pdataviewer.api.services.imports import ImportService, ImportValidationError, PreparedImport, prepare_import
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohort_race import CohortRaceRepository
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.database.repositories.longitudinal import LongitudinalRepository
from pdataviewer.parsers.concepts import ParsedCDM, RawMapping

BIOMARKER_CSV = b"participantNumber,cohort,measurement,diagnosis\n1,Study A,42,PD\n"
COHORTS = {"Study A": 7}
CSV_CONTENTS = b"cohort,value\nStudy A,10\n"


def make_zip(files: dict[str, bytes]) -> bytes:
    buffer = BytesIO()

    with ZipFile(buffer, "w") as archive:
        for filename, contents in files.items():
            archive.writestr(filename, contents)

    return buffer.getvalue()


@pytest.fixture
def repositories() -> dict[UploadType, MagicMock]:
    cohorts = create_autospec(CohortRepository, instance=True, spec_set=True)
    cohorts.get_name_to_id_map.return_value = COHORTS
    return {
        UploadType.METADATA: cohorts,
        UploadType.CDM: create_autospec(ConceptRepository, instance=True, spec_set=True),
        UploadType.LONGITUDINAL: create_autospec(LongitudinalRepository, instance=True, spec_set=True),
        UploadType.BIOMARKERS: create_autospec(BiomarkerRepository, instance=True, spec_set=True),
        UploadType.RACE: create_autospec(CohortRaceRepository, instance=True, spec_set=True),
    }


@pytest.fixture
def service(repositories: dict[UploadType, MagicMock]) -> ImportService:
    return ImportService(
        session=MagicMock(),
        cohort_repository=cast(CohortRepository, repositories[UploadType.METADATA]),
        concept_repository=cast(ConceptRepository, repositories[UploadType.CDM]),
        longitudinal_repository=cast(LongitudinalRepository, repositories[UploadType.LONGITUDINAL]),
        biomarker_repository=cast(BiomarkerRepository, repositories[UploadType.BIOMARKERS]),
        cohort_race_repository=cast(CohortRaceRepository, repositories[UploadType.RACE]),
    )


@pytest.fixture
def import_methods(repositories: dict[UploadType, MagicMock]) -> dict[UploadType, AsyncMock]:
    return {
        UploadType.METADATA: repositories[UploadType.METADATA].import_metadata,
        UploadType.CDM: repositories[UploadType.CDM].import_cdm,
        UploadType.LONGITUDINAL: repositories[UploadType.LONGITUDINAL].import_measurements,
        UploadType.BIOMARKERS: repositories[UploadType.BIOMARKERS].import_measurements,
        UploadType.RACE: repositories[UploadType.RACE].import_counts,
    }


def test_prepare_import_accepts_csv_and_normalizes_filename():
    result = prepare_import(filename=" Age.CSV ", contents=CSV_CONTENTS, upload_type=UploadType.BIOMARKERS)

    assert result == PreparedImport(filename="Age.CSV", contents=CSV_CONTENTS, upload_type=UploadType.BIOMARKERS)


def test_prepare_import_accepts_valid_zip():
    contents = make_zip({"Age.csv": CSV_CONTENTS})
    result = prepare_import(filename="measurements.ZIP", contents=contents, upload_type=UploadType.BIOMARKERS)

    assert result == PreparedImport(filename="measurements.ZIP", contents=contents, upload_type=UploadType.BIOMARKERS)


@pytest.mark.parametrize("filename", ["", " "])
def test_prepare_import_rejects_missing_filename(filename):
    with pytest.raises(ImportValidationError, match="No filename"):
        prepare_import(filename=filename, contents=CSV_CONTENTS, upload_type=UploadType.BIOMARKERS)


def test_prepare_import_rejects_empty_contents():
    with pytest.raises(ImportValidationError, match="uploaded file is empty"):
        prepare_import(filename="Age.csv", contents=b"", upload_type=UploadType.BIOMARKERS)


@pytest.mark.parametrize("filename", ["Age.xlsx", "README"])
def test_prepare_import_rejects_unsupported_file_types(filename):
    with pytest.raises(ImportValidationError, match="Invalid file type"):
        prepare_import(filename=filename, contents=CSV_CONTENTS, upload_type=UploadType.BIOMARKERS)


def test_prepare_import_rejects_invalid_zip():
    with pytest.raises(ImportValidationError, match="not a valid ZIP archive"):
        prepare_import(filename="measurements.zip", contents=b"not a zip archive", upload_type=UploadType.BIOMARKERS)


@pytest.mark.parametrize(
    ("upload_type", "contents"),
    [
        (
            UploadType.METADATA,
            b"cohort,participants,healthyControls,prodromalPatients,pdPatients,"
            b"longitudinalPatients,followUpInterval,location,doi,link,color\nStudy A,2,1,0,1,2,,,,,#123456\n",
        ),
        (UploadType.CDM, b"Feature,Study A\nAge,age_a\n"),
        (UploadType.LONGITUDINAL, b"months,cohort,patientCount,totalPatientCount\n0,Study A,1,2\n"),
        (UploadType.BIOMARKERS, BIOMARKER_CSV),
        (
            UploadType.RACE,
            b"cohort,race,selected_count,valid_count,unknown_count,missing_count\nStudy A,White,1,2,0,0\n",
        ),
    ],
)
async def test_process_csv_delegates_to_correct_repository(
    service: ImportService, import_methods: dict[UploadType, AsyncMock], upload_type: UploadType, contents: bytes
):
    prepared = prepare_import(filename="Age.csv", contents=contents, upload_type=upload_type)
    await service.process(prepared)

    method = import_methods[upload_type]
    method.assert_awaited_once()
    if upload_type == UploadType.CDM:
        method.assert_awaited_once_with(ParsedCDM("Age", ["Age"], {RawMapping("Age", "Study A", "age_a")}), COHORTS)
    else:
        (records,) = method.await_args.args
        assert not isinstance(records, bytes)
        assert len(list(records)) == 1

    for repository_type, method in import_methods.items():
        if repository_type != upload_type:
            method.assert_not_called()


async def test_process_zip_imports_csv_members_in_sorted_order(
    service: ImportService, import_methods: dict[UploadType, AsyncMock]
):
    contents = make_zip(
        {
            "z.csv": BIOMARKER_CSV,
            "B.csv": BIOMARKER_CSV,
            "a.CSV": BIOMARKER_CSV,
            "nested/MoCA.csv": BIOMARKER_CSV,
            "README.md": b"documentation",
            "directory.csv/": b"",
        }
    )

    prepared = prepare_import(filename="measurements.zip", contents=contents, upload_type=UploadType.BIOMARKERS)
    await service.process(prepared)
    method = import_methods[UploadType.BIOMARKERS]

    assert [next(args.args[0])["variable"] for args in method.await_args_list] == ["a", "B", "MoCA", "z"]
    assert method.call_count == 4

    for upload_type, other_method in import_methods.items():
        if upload_type != UploadType.BIOMARKERS:
            other_method.assert_not_called()


@pytest.mark.parametrize("files", [{}, {"README.md": b"documentation", "directory.csv/": b""}])
def test_prepare_import_rejects_archives_without_csv_files(files: dict[str, bytes]):
    with pytest.raises(ImportValidationError, match="contains no CSV files"):
        prepare_import("measurements.zip", make_zip(files), UploadType.BIOMARKERS)


@pytest.mark.parametrize(
    ("filename", "contents"),
    [("nested/ .csv", CSV_CONTENTS), ("archive.zip", make_zip({"nested/ .csv": CSV_CONTENTS}))],
)
def test_prepare_import_rejects_missing_variable_names(filename, contents):
    with pytest.raises(ImportValidationError, match="variable name") as exc:
        prepare_import(filename, contents, UploadType.BIOMARKERS)

    assert filename in str(exc.value)
    assert "nested/ .csv" in str(exc.value)


def test_prepare_import_rejects_encrypted_csv(monkeypatch):
    member = ZipInfo("nested/Age.csv")
    member.flag_bits = 1
    monkeypatch.setattr(imports, "get_csv_members", lambda archive: [member])

    with pytest.raises(ImportValidationError, match=r"CSV member 'nested/Age\.csv' in 'age\.zip' is encrypted"):
        prepare_import("age.zip", make_zip({member.filename: CSV_CONTENTS}), UploadType.BIOMARKERS)


async def test_corrupt_member_is_reported_only_when_reading(service, monkeypatch):
    contents = make_zip({"nested/Age.csv": CSV_CONTENTS})

    def fail_read(*args):
        raise BadZipFile("CRC check failed")

    monkeypatch.setattr(ZipFile, "read", fail_read)
    prepared = prepare_import("age.zip", contents, UploadType.BIOMARKERS)
    with pytest.raises(ImportValidationError, match="CRC check failed") as exc:
        await service.process(prepared)

    assert exc.value.__notes__ == ["Import source: 'age.zip::nested/Age.csv'"]


async def test_process_zip_rejects_invalid_archive(
    service: ImportService, import_methods: dict[UploadType, AsyncMock]
):
    prepared = PreparedImport(
        filename="measurements.zip", contents=b"invalid archive", upload_type=UploadType.BIOMARKERS
    )

    with pytest.raises(ImportValidationError, match="not a valid ZIP archive"):
        await service.process(prepared)

    for method in import_methods.values():
        method.assert_not_called()


async def test_process_rejects_unsupported_file_type(
    service: ImportService, import_methods: dict[UploadType, AsyncMock]
):
    prepared = PreparedImport(filename="Age.xlsx", contents=CSV_CONTENTS, upload_type=UploadType.BIOMARKERS)

    with pytest.raises(ImportValidationError, match="Unsupported file type"):
        await service.process(prepared)

    for method in import_methods.values():
        method.assert_not_called()


async def test_process_rejects_unsupported_upload_type(
    service: ImportService, import_methods: dict[UploadType, AsyncMock]
):
    prepared = PreparedImport(filename="Age.csv", contents=CSV_CONTENTS, upload_type=cast(UploadType, "unsupported"))

    with pytest.raises(ValueError, match="Unsupported upload type"):
        await service.process(prepared)

    for method in import_methods.values():
        method.assert_not_called()


async def test_process_propagates_repository_errors(
    service: ImportService, import_methods: dict[UploadType, AsyncMock]
):
    method = import_methods[UploadType.BIOMARKERS]
    method.side_effect = ValueError("Invalid measurement")
    prepared = prepare_import(filename="Age.csv", contents=BIOMARKER_CSV, upload_type=UploadType.BIOMARKERS)

    with pytest.raises(ValueError, match="Invalid measurement") as exc:
        await service.process(prepared)

    assert exc.value is method.side_effect
    assert exc.value.__notes__ == ["Import source: 'Age.csv'"]
    method.assert_awaited_once()
