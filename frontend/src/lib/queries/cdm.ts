import { queryOptions } from "@tanstack/react-query";

import { fetchModalities, fetchVariables } from "@/lib/api/cdm";

export const cdmQueries = {
  modalities: () =>
    queryOptions({
      queryKey: ["cdm", "modalities"],
      queryFn: ({ signal }) => fetchModalities(signal),
    }),

  variables: () =>
    queryOptions({
      queryKey: ["cdm", "variables"],
      queryFn: ({ signal }) => fetchVariables(signal),
    }),
};
