from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert

from pdataviewer.database.models import Concept, ConceptSource, Mapping
from pdataviewer.database.repositories.base import BaseRepository
from pdataviewer.parsers.concepts import ParsedCDM, RawMapping


class ConceptRepository(BaseRepository):
    """Read and import concepts and mappings."""

    async def get_modalities(self) -> list[str]:
        """Return all distinct mapping modalities."""
        result = await self.session.execute(select(Mapping.modality).distinct().order_by(Mapping.modality))
        return list(result.scalars().all())

    async def get_variable_names(self, source_type: ConceptSource | None = None) -> list[str]:
        """Return unique concept variable names."""
        statement = select(Concept.variable).distinct().order_by(Concept.variable)

        if source_type is not None:
            statement = statement.where(Concept.source_type == source_type)

        result = await self.session.execute(statement)
        return list(result.scalars().all())

    async def import_cdm(self, parsed: ParsedCDM, cohort_map: dict[str, int]) -> None:
        """Persist a modality using the same cohort identifiers used during parsing."""
        if not parsed.variables:
            return

        await self._insert_cdm_concepts(parsed.variables)
        cdm_concept_map = await self._get_cdm_concept_map(parsed.variables)
        cohort_concepts = {(mapping.cohort_variable, cohort_map[mapping.cohort_name]) for mapping in parsed.mappings}
        await self._insert_cohort_concepts(cohort_concepts)
        cohort_concept_map = await self._get_cohort_concept_map(cohort_concepts)
        await self._insert_mappings(
            raw_mappings=parsed.mappings,
            modality=parsed.modality,
            cohort_map=cohort_map,
            cdm_concept_map=cdm_concept_map,
            cohort_concept_map=cohort_concept_map,
        )

    async def _insert_cdm_concepts(self, variables: list[str]) -> None:
        concepts = [
            {"variable": variable, "source_type": ConceptSource.CDM, "cohort_id": None} for variable in variables
        ]

        statement = pg_insert(Concept).values(concepts).on_conflict_do_nothing(constraint="uq_variable_source_cohort")
        await self.session.execute(statement)

    async def _get_cdm_concept_map(self, variables: list[str]) -> dict[str, int]:
        result = await self.session.execute(
            select(Concept.variable, Concept.id).where(
                Concept.source_type == ConceptSource.CDM, Concept.variable.in_(variables)
            )
        )
        return {variable: concept_id for variable, concept_id in result.all()}

    async def _insert_cohort_concepts(self, concepts: set[tuple[str, int]]) -> None:
        if not concepts:
            return

        values = [
            {"variable": variable, "source_type": ConceptSource.COHORT, "cohort_id": cohort_id}
            for variable, cohort_id in concepts
        ]

        statement = pg_insert(Concept).values(values).on_conflict_do_nothing(constraint="uq_variable_source_cohort")
        await self.session.execute(statement)

    async def _get_cohort_concept_map(self, concepts: set[tuple[str, int]]) -> dict[tuple[str, int], int]:
        if not concepts:
            return {}

        variables = {variable for variable, _ in concepts}
        cohort_ids = {cohort_id for _, cohort_id in concepts}

        result = await self.session.execute(
            select(Concept.variable, Concept.cohort_id, Concept.id).where(
                Concept.source_type == ConceptSource.COHORT,
                Concept.variable.in_(variables),
                Concept.cohort_id.in_(cohort_ids),
            )
        )

        return {
            (variable, cohort_id): concept_id
            for variable, cohort_id, concept_id in result.all()
            if cohort_id is not None
        }

    async def _insert_mappings(
        self,
        *,
        raw_mappings: set[RawMapping],
        modality: str,
        cohort_map: dict[str, int],
        cdm_concept_map: dict[str, int],
        cohort_concept_map: dict[tuple[str, int], int],
    ) -> None:
        mappings: dict[tuple[int, int, str], dict[str, int | str]] = {}

        for raw_mapping in raw_mappings:
            source_id = cdm_concept_map.get(raw_mapping.cdm_variable)
            cohort_id = cohort_map.get(raw_mapping.cohort_name)

            if source_id is None or cohort_id is None:
                continue

            target_id = cohort_concept_map.get((raw_mapping.cohort_variable, cohort_id))

            if target_id is None:
                continue

            key = (source_id, target_id, modality)
            mappings[key] = {"source_id": source_id, "target_id": target_id, "modality": modality}

        if not mappings:
            return

        statement = (
            pg_insert(Mapping)
            .values(list(mappings.values()))
            .on_conflict_do_nothing(constraint=("uq_mapping_source_target_modality"))
        )
        await self.session.execute(statement)
