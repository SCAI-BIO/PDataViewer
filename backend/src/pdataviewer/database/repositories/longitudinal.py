from typing import TypedDict

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from pdataviewer.database.models import Cohort, LongitudinalMeasurement
from pdataviewer.database.repositories.base import BaseRepository
from pdataviewer.import_records import LongitudinalImportRecord


class LongitudinalMeasurementRecord(TypedDict):
    id: int
    months: float
    variable: str
    patientCount: int
    totalPatientCount: int
    cohort: str


class LongitudinalRepository(BaseRepository):
    """Read and import longitudinal measurements."""

    async def get_all(
        self, variable: str | None = None, cohort_name: str | None = None
    ) -> list[LongitudinalMeasurementRecord]:
        """Return longitudinal measurements with cohort names."""
        statement = select(
            LongitudinalMeasurement.id.label("id"),
            LongitudinalMeasurement.months.label("months"),
            LongitudinalMeasurement.variable.label("variable"),
            LongitudinalMeasurement.patient_count.label("patient_count"),
            LongitudinalMeasurement.total_patient_count.label("total_patient_count"),
            Cohort.name.label("cohort"),
        ).join(Cohort, LongitudinalMeasurement.cohort_id == Cohort.id)

        if variable is not None:
            statement = statement.where(LongitudinalMeasurement.variable == variable)

        if cohort_name is not None:
            statement = statement.where(Cohort.name == cohort_name)

        result = await self.session.execute(statement)

        return [
            LongitudinalMeasurementRecord(
                id=row["id"],
                months=row["months"],
                variable=row["variable"],
                patientCount=row["patient_count"],
                totalPatientCount=row["total_patient_count"],
                cohort=row["cohort"],
            )
            for row in result.mappings().all()
        ]

    async def get_variables(self) -> list[str]:
        """Return all distinct longitudinal variables."""
        result = await self.session.execute(
            select(LongitudinalMeasurement.variable).distinct().order_by(LongitudinalMeasurement.variable)
        )
        return list(result.scalars().all())

    async def import_measurements(self, records: list[LongitudinalImportRecord]) -> None:
        """Insert previously unseen cohort visits."""
        if not records:
            return

        statement = (
            pg_insert(LongitudinalMeasurement)
            .values(records)
            .on_conflict_do_nothing(constraint="uq_variable_months_cohort")
        )
        await self.session.execute(statement)
