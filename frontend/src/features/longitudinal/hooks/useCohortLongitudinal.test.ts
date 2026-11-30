// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { mockLongitudinalData, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import { useCohortLongitudinal } from "./useCohortLongitudinal";

const MEASUREMENTS_URL = `${TEST_API_URL}/longitudinal/:variable/:cohort`;

function setup(initialCohort: string, initialVariables: readonly string[]) {
  const { wrapper } = createTestWrapper({ route: null });

  return renderHook(
    ({ cohort, variables }) => useCohortLongitudinal(cohort, variables),
    {
      wrapper,
      initialProps: {
        cohort: initialCohort,
        variables: initialVariables,
      },
    },
  );
}

it.each([
  { cohort: "", variables: ["Age"] },
  { cohort: "Study A", variables: [] },
])("does not fetch without a cohort and variables", ({ cohort, variables }) => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const { result } = setup(cohort, variables);

  expect(result.current).toMatchObject({
    series: [],
    failedVariables: [],
    unavailableVariables: [],
    isPending: false,
  });

  expect(fetch).not.toHaveBeenCalled();
});

it("loads multiple variables and updates results when the cohort changes", async () => {
  const variables = ["Age", "Study Visit"];
  const { result, rerender } = setup("Study A", variables);

  expect(result.current.isPending).toBe(true);

  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
    expect(result.current.series).toMatchObject(
      variables.map((name) => ({
        name,
        points: [
          { months: 0, retentionPercent: 80 },
          { months: 12, retentionPercent: 60 },
        ],
      })),
    );
  });

  rerender({ cohort: "Study B", variables });

  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
    expect(result.current.series).toMatchObject(
      variables.map((name) => ({
        name,
        points: [
          { months: 0, retentionPercent: 80 },
          { months: 6, retentionPercent: 60 },
        ],
      })),
    );
  });
});

it("preserves successful series and retries only failed variables", async () => {
  server.use(
    http.get(MEASUREMENTS_URL, ({ params }) => {
      switch (params.variable) {
        case "Age":
          return HttpResponse.json(
            mockLongitudinalData.filter((row) => row.cohort === "Study A"),
          );

        case "Motor score":
          return HttpResponse.json(
            { detail: "Measurements unavailable" },
            { status: 503 },
          );

        case "Invalid counts":
          return HttpResponse.json([
            {
              cohort: "Study A",
              months: 0,
              patientCount: 120,
              totalPatientCount: 100,
            },
          ]);

        default:
          return HttpResponse.json([]);
      }
    }),
  );

  const { result } = setup("Study A", [
    "Age",
    "Motor score",
    "Unknown variable",
    "Invalid counts",
  ]);

  await waitFor(() => {
    expect(result.current.isPending).toBe(false);
    expect(result.current.series.map((item) => item.name)).toEqual(["Age"]);

    expect(result.current.failedVariables).toEqual([
      { variable: "Motor score", message: "Measurements unavailable" },
    ]);

    expect(result.current.unavailableVariables).toEqual([
      "Unknown variable",
      "Invalid counts",
    ]);
  });

  server.use(
    http.get(MEASUREMENTS_URL, () =>
      HttpResponse.json([
        {
          cohort: "Study A",
          months: 0,
          patientCount: 50,
          totalPatientCount: 100,
        },
      ]),
    ),
  );

  const fetch = vi.spyOn(globalThis, "fetch");

  act(() => result.current.retryFailed());

  await waitFor(() => {
    expect(result.current.failedVariables).toEqual([]);
    expect(result.current.series.map((item) => item.name)).toEqual([
      "Age",
      "Motor score",
    ]);
    expect(result.current.isPending).toBe(false);
  });

  expect(result.current.series[1].points).toMatchObject([
    { months: 0, retentionPercent: 50 },
  ]);

  expect(result.current.unavailableVariables).toEqual([
    "Unknown variable",
    "Invalid counts",
  ]);

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/longitudinal/Motor%20score/Study%20A`,
    expect.objectContaining({ method: "GET" }),
  );
});
