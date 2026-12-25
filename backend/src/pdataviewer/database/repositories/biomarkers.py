from collections import defaultdict
from collections.abc import Iterable
from itertools import batched

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from pdataviewer.database.models import BiomarkerMeasurement, Cohort
from pdataviewer.database.repositories.base import BaseRepository
from pdataviewer.import_records import BiomarkerImportRecord

BIOMARKER_BATCH_SIZE = 5000


class BiomarkerRepository(BaseRepository):
    """Read and import participant-level biomarker measurements."""

    async def get_variables(self) -> list[str]:
        """Return all distinct biomarker variables."""
        result = await self.session.execute(
            select(BiomarkerMeasurement.variable).distinct().order_by(BiomarkerMeasurement.variable)
        )

        return list(result.scalars().all())

    async def get_cohorts_for_variable(self, variable: str) -> list[str]:
        """Return cohorts that contain a biomarker variable."""
        result = await self.session.execute(
            select(Cohort.name)
            .join(BiomarkerMeasurement, Cohort.id == BiomarkerMeasurement.cohort_id)
            .where(BiomarkerMeasurement.variable == variable)
            .distinct()
            .order_by(Cohort.name)
        )

        return list(result.scalars().all())

    async def get_diagnoses_by_cohort(self, variable: str) -> dict[str, list[str]]:
        """Return diagnoses grouped by cohort for a biomarker."""
        result = await self.session.execute(
            select(Cohort.name, BiomarkerMeasurement.diagnosis)
            .join(BiomarkerMeasurement, Cohort.id == BiomarkerMeasurement.cohort_id)
            .where(BiomarkerMeasurement.variable == variable)
            .distinct()
            .order_by(Cohort.name, BiomarkerMeasurement.diagnosis)
        )

        diagnoses_by_cohort: dict[str, list[str]] = defaultdict(list)

        for cohort_name, diagnosis in result.all():
            diagnoses_by_cohort[cohort_name].append(diagnosis)

        return dict(diagnoses_by_cohort)

    async def get_measurement_values(
        self, variable: str, cohort_name: str, diagnosis: str | None = None
    ) -> list[float]:
        """Return measurement values matching the filters."""
        statement = (
            select(BiomarkerMeasurement.measurement)
            .join(Cohort, Cohort.id == BiomarkerMeasurement.cohort_id)
            .where(BiomarkerMeasurement.variable == variable, Cohort.name == cohort_name)
            .order_by(BiomarkerMeasurement.id)
        )

        if diagnosis is not None:
            statement = statement.where(BiomarkerMeasurement.diagnosis == diagnosis)

        result = await self.session.execute(statement)

        return list(result.scalars().all())

    async def import_measurements(self, records: Iterable[BiomarkerImportRecord]) -> None:
        """Insert measurements without materializing a second copy of the full dataset."""
        for batch in batched(records, BIOMARKER_BATCH_SIZE, strict=False):
            await self._insert_batch(list(batch))

    async def _insert_batch(self, batch: list[BiomarkerImportRecord]) -> None:
        """Insert one biomarker measurement batch."""
        statement = (
            pg_insert(BiomarkerMeasurement)
            .values(batch)
            .on_conflict_do_nothing(constraint="uq_participant_cohort_variable")
        )

        await self.session.execute(statement)
