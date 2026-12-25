// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";

import { mockLongitudinalVariables, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import { useLongitudinal } from "./useLongitudinal";

function setup(route = "/longitudinal") {
  const { wrapper } = createTestWrapper({ route });

  return renderHook(useLongitudinal, { wrapper });
}

it("selects Study Visit by default and prepares retention series", async () => {
  const { result } = setup();

  await waitFor(() => {
    expect(result.current.variables).toEqual(mockLongitudinalVariables);
    expect(result.current.selectedVariable).toBe("Study Visit");
    expect(result.current.measurementsQuery.isSuccess).toBe(true);
    expect(result.current.colors).toEqual({
      "Study A": "#2563eb",
      "Study B": "#059669",
    });
  });

  expect(result.current.measurementsQuery.data).toMatchObject([
    {
      name: "Study A",
      points: [
        { months: 0, retentionPercent: 80 },
        { months: 12, retentionPercent: 60 },
      ],
    },
    {
      name: "Study B",
      points: [
        { months: 0, retentionPercent: 80 },
        { months: 6, retentionPercent: 60 },
      ],
    },
  ]);

  server.use(
    http.get(`${TEST_API_URL}/longitudinal/Age`, () =>
      HttpResponse.json([
        {
          cohort: "Study A",
          months: 6,
          patientCount: 25,
          totalPatientCount: 50,
        },
      ]),
    ),
  );

  act(() => result.current.setUserSelection("Age"));

  await waitFor(() => {
    expect(result.current.selectedVariable).toBe("Age");
    expect(result.current.measurementsQuery.data).toMatchObject([
      {
        name: "Study A",
        points: [{ months: 6, retentionPercent: 50 }],
      },
    ]);
  });

  act(() => result.current.setUserSelection(""));

  expect(result.current.selectedVariable).toBe("");
  expect(result.current.measurementsQuery.fetchStatus).toBe("idle");
  expect(result.current.measurementsQuery.data).toBeUndefined();

  act(() => result.current.setUserSelection(null));

  expect(result.current.selectedVariable).toBe("Study Visit");
});

it("requires manual selection when Study Visit is unavailable", async () => {
  server.use(
    http.get(`${TEST_API_URL}/longitudinal/`, () => HttpResponse.json(["Age"])),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.variables).toEqual(["Age"]);
  });

  expect(result.current.selectedVariable).toBe("");
  expect(result.current.measurementsQuery.fetchStatus).toBe("idle");

  act(() => result.current.setUserSelection("Age"));

  await waitFor(() => {
    expect(result.current.measurementsQuery.isSuccess).toBe(true);
  });

  expect(result.current.selectedVariable).toBe("Age");
});

it("preserves cached measurements when refreshing fails", async () => {
  const { result } = setup();

  await waitFor(() => {
    expect(result.current.measurementsQuery.isSuccess).toBe(true);
  });

  const previous = result.current.measurementsQuery.data;

  server.use(
    http.get(`${TEST_API_URL}/longitudinal/:variable`, () =>
      HttpResponse.json(
        { detail: "Measurements unavailable" },
        { status: 503 },
      ),
    ),
  );

  await act(async () => {
    await result.current.measurementsQuery.refetch();
  });

  await waitFor(() => {
    expect(result.current.measurementsQuery.isError).toBe(true);
  });

  expect(result.current.measurementsQuery.error?.message).toBe(
    "Measurements unavailable",
  );
  expect(result.current.measurementsQuery.data).toEqual(previous);
});

it("provides fallback data when initial queries fail", async () => {
  server.use(
    http.get(`${TEST_API_URL}/longitudinal/`, () => HttpResponse.error()),
    http.get(`${TEST_API_URL}/cohorts/metadata`, () => HttpResponse.error()),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.variablesQuery.isError).toBe(true);
    expect(result.current.metadataQuery.isError).toBe(true);
  });

  expect(result.current.variables).toEqual([]);
  expect(result.current.colors).toEqual({});
  expect(result.current.selectedVariable).toBe("");
  expect(result.current.measurementsQuery.fetchStatus).toBe("idle");
});

it("does not fetch measurements for an unknown variable in a link", async () => {
  const { result } = setup("/longitudinal?variable=Unknown");

  await waitFor(() => {
    expect(result.current.variablesQuery.isSuccess).toBe(true);
  });

  expect(result.current.selectedVariable).toBe("");
  expect(result.current.measurementsQuery.fetchStatus).toBe("idle");
  expect(result.current.measurementsQuery.isEnabled).toBe(false);
});
