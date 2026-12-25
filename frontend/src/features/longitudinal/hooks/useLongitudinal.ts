import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { cohortQueries, selectCohortColors } from "@/lib/queries/cohorts";

import { longitudinalQueries } from "../queries";
import { groupRetentionByCohort } from "../utils/retention";

const EMPTY_VARIABLES: string[] = [];
const EMPTY_COLORS: Readonly<Record<string, string>> = {};
const DEFAULT_VARIABLE = "Study Visit";

export function useLongitudinal() {
  const [userSelection, setUserSelection] = useState<string | null>(null);
  const variablesQuery = useQuery(longitudinalQueries.variables());
  const variables = variablesQuery.data ?? EMPTY_VARIABLES;

  const selectedVariable =
    userSelection ??
    (variables.includes(DEFAULT_VARIABLE) ? DEFAULT_VARIABLE : "");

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
