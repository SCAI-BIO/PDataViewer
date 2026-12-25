import { queryOptions } from "@tanstack/react-query";

import { fetchCohorts, fetchMetadata, type Metadata } from "@/lib/api/cohorts";

export const cohortQueries = {
  list: () =>
    queryOptions({
      queryKey: ["cohorts", "list"],
      queryFn: ({ signal }) => fetchCohorts(signal),
    }),

  metadata: () =>
    queryOptions({
      queryKey: ["cohorts", "metadata"],
      queryFn: ({ signal }) => fetchMetadata(signal),
    }),
};

export function selectCohortColors(metadata: Metadata): Record<string, string> {
  return Object.fromEntries(
    Object.entries(metadata).map(([cohort, values]) => [cohort, values.color]),
  );
}
