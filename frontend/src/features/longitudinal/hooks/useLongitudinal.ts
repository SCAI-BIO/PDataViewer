import { useQuery } from "@tanstack/react-query";

import { useExplorationParams } from "@/hooks/useExplorationParams";
import { cohortQueries, selectCohortColors } from "@/lib/queries/cohorts";

import { longitudinalQueries } from "../queries";
import { groupRetentionByCohort } from "../utils/retention";

const EMPTY_VARIABLES: string[] = [];
const EMPTY_COLORS: Readonly<Record<string, string>> = {};
const DEFAULT_VARIABLE = "Study Visit";

export function useLongitudinal() {
  const { params, updateParams } = useExplorationParams();
  const variablesQuery = useQuery(longitudinalQueries.variables());
  const variables = variablesQuery.data ?? EMPTY_VARIABLES;

  // An absent parameter uses the default. An empty one keeps the chart cleared.
  const requestedVariable = params.get("variable") ?? DEFAULT_VARIABLE;
  const selectedVariable = variables.includes(requestedVariable)
    ? requestedVariable
    : "";

  function setUserSelection(variable: string | null) {
    updateParams({ variable });
  }

  const measurementsQuery = useQuery({
    ...longitudinalQueries.byVariable(selectedVariable),
    select: groupRetentionByCohort,
  });

  const metadataQuery = useQuery({
    ...cohortQueries.metadata(),
    select: selectCohortColors,
  });

  return {
    selectedVariable,
    setUserSelection,
    variables,
    colors: metadataQuery.data ?? EMPTY_COLORS,
    variablesQuery,
    measurementsQuery,
    metadataQuery,
  };
}
