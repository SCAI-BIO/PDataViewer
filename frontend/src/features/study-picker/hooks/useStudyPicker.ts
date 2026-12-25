import { useQuery } from "@tanstack/react-query";

import { useExplorationParams } from "@/hooks/useExplorationParams";
import type { Metadata } from "@/lib/api/cohorts";
import { cohortQueries } from "@/lib/queries/cohorts";

import { fetchStudyPickerVariables } from "../api";
import { studyPickerQueries } from "../queries";
import type { RankedCohort } from "../types";

const EMPTY_VARIABLES: string[] = [];
const EMPTY_RANKINGS: RankedCohort[] = [];
const EMPTY_METADATA: Metadata = {};

export function useStudyPicker() {
  const { params, updateParams } = useExplorationParams();

  const variablesQuery = useQuery({
    queryKey: ["study-picker", "variables"],
    queryFn: ({ signal }) => fetchStudyPickerVariables(signal),
  });

  const metadataQuery = useQuery(cohortQueries.metadata());

  const availableVariables = variablesQuery.data ?? EMPTY_VARIABLES;
  const available = new Set(availableVariables);
  const requested = [...new Set(params.getAll("variables"))];
  const selectedVariables = requested.filter((name) => available.has(name));

  // Never restore a ranking for a partial selection from a stale link.
  const submittedVariables =
    params.get("ranked") === "1" &&
    selectedVariables.length === requested.length
      ? selectedVariables
      : EMPTY_VARIABLES;

  const rankingQuery = useQuery(
    studyPickerQueries.rankings(submittedVariables),
  );

  function updateSelectedVariables(nextVariables: string[]) {
    const normalized = [
      ...new Set(
        nextVariables.map((variable) => variable.trim()).filter(Boolean),
      ),
    ];

    const unchanged =
      normalized.length === selectedVariables.length &&
      normalized.every(
        (variable, index) => variable === selectedVariables[index],
      );

    if (unchanged) return;

    // The first edit after a ranking starts a new draft. Later edits reuse it.
    updateParams(
      { variables: normalized, ranked: null },
      { replace: submittedVariables.length === 0 },
    );
  }

  function submitRanking() {
    if (selectedVariables.length === 0) return;

    if (submittedVariables.length > 0) {
      void rankingQuery.refetch();
      return;
    }

    // Replace the draft so Back returns directly to the previous ranking.
    updateParams(
      { variables: selectedVariables, ranked: "1" },
      { replace: true },
    );
  }

  return {
    selectedVariables,
    submittedVariables,
    updateSelectedVariables,
    submitRanking,
    availableVariables,
    metadata: metadataQuery.data ?? EMPTY_METADATA,
    rankings: rankingQuery.data ?? EMPTY_RANKINGS,
    canRank: selectedVariables.length > 0 && !rankingQuery.isFetching,
    hasSubmitted: submittedVariables.length > 0,
    isRanking: rankingQuery.isFetching,
    variablesQuery,
    metadataQuery,
    rankingQuery,
  };
}
