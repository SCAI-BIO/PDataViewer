from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from pdataviewer.database.models import Cohort, LongitudinalMeasurement
from pdataviewer.database.repositories.base import BaseRepository
from pdataviewer.import_records import CohortImportRecord


class CohortRepository(BaseRepository):
    """Read and import cohort metadata."""

    async def get_all(self) -> list[Cohort]:
        """Return all cohorts ordered by name."""
        result = await self.session.execute(select(Cohort).order_by(Cohort.name))
        return list(result.scalars().all())

    async def get_names(self) -> list[str]:
        """Return all cohort names in alphabetical order."""
        result = await self.session.execute(select(Cohort.name).order_by(Cohort.name))
        return list(result.scalars().all())

    async def get_name_to_id_map(self) -> dict[str, int]:
        """Return cohort database identifiers keyed by cohort name."""
        result = await self.session.execute(select(Cohort.name, Cohort.id))
        return {name: cohort_id for name, cohort_id in result.all()}

    async def get_longitudinal_cohort_ids(self) -> set[int]:
        """Return cohorts with imported longitudinal measurements."""
        statement = select(LongitudinalMeasurement.cohort_id).distinct()
        result = await self.session.execute(statement)
        return set(result.scalars().all())

    async def import_metadata(self, cohorts_data: list[CohortImportRecord]) -> None:
        """Insert new cohorts without replacing existing metadata."""
        if not cohorts_data:
            return

        statement = pg_insert(Cohort).values(cohorts_data).on_conflict_do_nothing(index_elements=[Cohort.name])

        await self.session.execute(statement)
