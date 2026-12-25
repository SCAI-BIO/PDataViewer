import { queryOptions } from "@tanstack/react-query";

import { fetchChordDiagram } from "./api";

export const mappingsQueries = {
  chord: (modality: string) => {
    const selectedModality = modality.trim();

    return queryOptions({
      queryKey: ["visualization", "chords", selectedModality] as const,
      queryFn: ({ signal }) => fetchChordDiagram(selectedModality, signal),
      enabled: selectedModality.length > 0,
    });
  },
};
