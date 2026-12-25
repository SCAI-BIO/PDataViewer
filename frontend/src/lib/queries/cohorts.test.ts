import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it } from "vitest";

import { mockMetadata } from "@/test/mocks/handlers";

import { cohortQueries, selectCohortColors } from "./cohorts";

it("shares raw metadata with observers that only need cohort colors", () => {
  const client = new QueryClient();
  const metadata = cohortQueries.metadata();
  client.setQueryData(metadata.queryKey, mockMetadata);

  const colors = new QueryObserver(client, {
    ...metadata,
    select: selectCohortColors,
  });

  expect(colors.getCurrentResult().data).toEqual({
    "Study A": mockMetadata["Study A"].color,
    "Study B": mockMetadata["Study B"].color,
  });
  expect(client.getQueryData(metadata.queryKey)).toEqual(mockMetadata);
  client.clear();
});
