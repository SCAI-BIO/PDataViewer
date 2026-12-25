import { useQuery } from "@tanstack/react-query";

import { useExplorationParams } from "@/hooks/useExplorationParams";

import { raceQueries } from "../queries";

const EMPTY_COHORTS: string[] = [];

export function useRaceDistribution() {
  const { params, updateParams } = useExplorationParams();
  const selectedCohort = params.get("cohort") ?? "";

  const cohortsQuery = useQuery(raceQueries.cohorts());
  const availableCohorts = cohortsQuery.data ?? EMPTY_COHORTS;

  const activeCohort = availableCohorts.includes(selectedCohort)
    ? selectedCohort
    : "";

  // Empty selection means all cohorts.
  const cohorts = activeCohort ? [activeCohort] : availableCohorts;

  const distributionQuery = useQuery(raceQueries.distribution(cohorts));

  function selectCohort(cohort: string) {
    updateParams({ cohort: cohort.trim() || null });
  }

  return {
    availableCohorts,
    selectedCohort: activeCohort,
    selectCohort,
    cohortsQuery,
    distributionQuery,
  };
}
