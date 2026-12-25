import io
import logging
import zipfile
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from sqlalchemy.ext.asyncio import AsyncSession

from pdataviewer.api.schemas import UploadType
from pdataviewer.api.upload_utils import (
    CSV_SUFFIX,
    SUPPORTED_UPLOAD_SUFFIXES,
    ZIP_SUFFIX,
    get_csv_members,
    get_file_suffix,
    get_variable_name,
)
from pdataviewer.database.repositories.biomarkers import BiomarkerRepository
from pdataviewer.database.repositories.cohort_race import CohortRaceRepository
from pdataviewer.database.repositories.cohorts import CohortRepository
from pdataviewer.database.repositories.concepts import ConceptRepository
from pdataviewer.database.repositories.longitudinal import LongitudinalRepository
from pdataviewer.parsers.biomarkers import parse_biomarkers
from pdataviewer.parsers.cohort_race import parse_counts
from pdataviewer.parsers.cohorts import parse_metadata
from pdataviewer.parsers.concepts import parse_cdm
from pdataviewer.parsers.longitudinal import parse_longitudinal

logger = logging.getLogger(__name__)
ZIP_ENCRYPTED_FLAG = 0x1


class ImportValidationError(ValueError):
    """Raised when an uploaded import file is invalid."""


@dataclass(frozen=True, slots=True)
class PreparedImport:
    """An upload checked for valid metadata. CSV contents are read during processing."""

    filename: str
    contents: bytes
    upload_type: UploadType


def _validated_variable_name(filename: str, *, archive_name: str | None = None) -> str:
    try:
        return get_variable_name(filename)
    except ValueError as error:
        if archive_name is not None:
            raise ImportValidationError(f"{error} in ZIP archive {archive_name!r}") from error
        raise ImportValidationError(str(error)) from error


def _open_zip_archive(contents: bytes) -> zipfile.ZipFile:
    try:
        return zipfile.ZipFile(io.BytesIO(contents))
    except (zipfile.BadZipFile, OSError, EOFError, ValueError, NotImplementedError) as error:
        raise ImportValidationError("The uploaded file is not a valid ZIP archive.") from error


def _csv_imports(archive: zipfile.ZipFile, filename: str) -> list[tuple[zipfile.ZipInfo, str]]:
    """Check all CSV member metadata before any import starts."""
    members = sorted(get_csv_members(archive), key=lambda member: member.filename.casefold())
    if not members:
        raise ImportValidationError(f"ZIP archive {filename!r} contains no CSV files.")

    imports = []
    for member in members:
        if member.flag_bits & ZIP_ENCRYPTED_FLAG:
            raise ImportValidationError(f"CSV member {member.filename!r} in {filename!r} is encrypted.")
        if member.file_size == 0:
            raise ImportValidationError(f"CSV member {member.filename!r} in {filename!r} is empty.")
        imports.append((member, _validated_variable_name(member.filename, archive_name=filename)))

    return imports


@contextmanager
def _import_source(source: str) -> Iterator[None]:
    """Keep the original exception and identify its CSV in the background task's traceback."""
    try:
        yield
    except Exception as error:
        error.add_note(f"Import source: {source!r}")
        raise


def prepare_import(filename: str, contents: bytes, upload_type: UploadType) -> PreparedImport:
    """Validate upload metadata without decompressing CSV members."""
    normalized_filename = filename.strip()

    if not normalized_filename:
        raise ImportValidationError("No filename was provided.")

    if not contents:
        raise ImportValidationError("The uploaded file is empty.")

    suffix = get_file_suffix(normalized_filename)
    if suffix not in SUPPORTED_UPLOAD_SUFFIXES:
        raise ImportValidationError("Invalid file type. Only .zip and .csv files are accepted.")

    if suffix == CSV_SUFFIX:
        _validated_variable_name(normalized_filename)
    else:
        with _open_zip_archive(contents) as archive:
            _csv_imports(archive, normalized_filename)

    return PreparedImport(filename=normalized_filename, contents=contents, upload_type=upload_type)


class ImportService:
    """Own transactions for imports using a fresh session shared by all repositories."""

    def __init__(
        self,
        session: AsyncSession,
        cohort_repository: CohortRepository,
        concept_repository: ConceptRepository,
        longitudinal_repository: LongitudinalRepository,
        biomarker_repository: BiomarkerRepository,
        cohort_race_repository: CohortRaceRepository,
    ) -> None:
        self.session = session
        self.cohort_repository = cohort_repository
        self.concept_repository = concept_repository
        self.longitudinal_repository = longitudinal_repository
        self.biomarker_repository = biomarker_repository
        self.cohort_race_repository = cohort_race_repository

    async def process(self, prepared_import: PreparedImport) -> None:
        """Process a prepared CSV file or ZIP archive."""
        suffix = get_file_suffix(prepared_import.filename)

        if suffix == CSV_SUFFIX:
            logger.info("Processing CSV file %r", prepared_import.filename)

            with _import_source(prepared_import.filename):
                await self._import_file(
                    prepared_import.upload_type,
                    prepared_import.contents,
                    _validated_variable_name(prepared_import.filename),
                )
            return

        if suffix != ZIP_SUFFIX:
            raise ImportValidationError(f"Unsupported file type for {prepared_import.filename!r}")

        if prepared_import.upload_type in {UploadType.BIOMARKERS, UploadType.LONGITUDINAL}:
            # Each variable can be large and is independent of the others.
            await self._process_zip_archive(prepared_import, self._import_file)
        else:
            async with self.session.begin():
                await self._process_zip_archive(prepared_import, self._run_import)

    async def _import_file(self, upload_type: UploadType, data: bytes, variable_name: str) -> None:
        """Commit a standalone CSV or one independent measurement variable."""
        async with self.session.begin():
            await self._run_import(upload_type, data, variable_name)

    async def _process_zip_archive(
        self, prepared_import: PreparedImport, import_member: Callable[[UploadType, bytes, str], Awaitable[None]]
    ) -> None:
        """Process all CSV files contained in a ZIP archive."""
        with _open_zip_archive(prepared_import.contents) as archive:
            imports = _csv_imports(archive, prepared_import.filename)
            logger.info("Found %d CSV files in archive %r", len(imports), prepared_import.filename)

            for index, (member, variable_name) in enumerate(imports, start=1):
                logger.info(
                    "[%d/%d] Importing %r from %r", index, len(imports), member.filename, prepared_import.filename
                )
                with _import_source(f"{prepared_import.filename}::{member.filename}"):
                    try:
                        data = archive.read(member)
                    except zipfile.BadZipFile as error:
                        raise ImportValidationError(
                            f"Could not read CSV member {member.filename!r}: {error}"
                        ) from error
                    await import_member(prepared_import.upload_type, data, variable_name)

    async def _run_import(self, upload_type: UploadType, data: bytes, variable_name: str) -> None:
        """Parse one file and pass validated records to the appropriate repository."""
        match upload_type:
            case UploadType.METADATA:
                await self.cohort_repository.import_metadata(parse_metadata(data))
            case UploadType.CDM:
                cohorts = await self.cohort_repository.get_name_to_id_map()
                parsed = parse_cdm(data, variable_name, cohorts.keys())
                await self.concept_repository.import_cdm(parsed, cohorts)
            case UploadType.LONGITUDINAL:
                cohorts = await self.cohort_repository.get_name_to_id_map()
                visits = parse_longitudinal(data, variable_name, cohorts)
                await self.longitudinal_repository.import_measurements(visits)
            case UploadType.BIOMARKERS:
                cohorts = await self.cohort_repository.get_name_to_id_map()
                measurements = parse_biomarkers(data, variable_name, cohorts)
                await self.biomarker_repository.import_measurements(measurements)
            case UploadType.RACE:
                await self.cohort_race_repository.import_counts(parse_counts(data))
            case _:
                raise ValueError(f"Unsupported upload type: {upload_type!r}")
