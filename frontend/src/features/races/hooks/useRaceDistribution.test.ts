// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import {
  mockCohorts,
  mockRaceDistribution,
  TEST_API_URL,
} from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import { useRaceDistribution } from "./useRaceDistribution";

const COHORTS_URL = `${TEST_API_URL}/races/cohorts`;
const DISTRIBUTION_URL = `${TEST_API_URL}/races/distribution`;

function setup() {
  const { wrapper } = createTestWrapper({ route: "/races" });

  return renderHook(useRaceDistribution, { wrapper });
}

it("loads all cohorts by default and supports cohort filtering", async () => {
  const { result } = setup();

  expect(result.current.distributionQuery.fetchStatus).toBe("idle");

  await waitFor(() => {
    expect(result.current.availableCohorts).toEqual(mockCohorts);
    expect(result.current.distributionQuery.data).toEqual(mockRaceDistribution);
  });

  expect(result.current.selectedCohort).toBe("");

  act(() => result.current.selectCohort(" Study A "));

  expect(result.current.selectedCohort).toBe("Study A");

  await waitFor(() => {
    expect(result.current.distributionQuery.data).toMatchObject([
      { name: "White", value: 60 },
      { name: "Asian", value: 20 },
    ]);
  });

  act(() => result.current.selectCohort(""));

  expect(result.current.selectedCohort).toBe("");

  await waitFor(() => {
    expect(result.current.distributionQuery.data).toEqual(mockRaceDistribution);
  });

  act(() => result.current.selectCohort("Unknown cohort"));

  expect(result.current.selectedCohort).toBe("");
  expect(result.current.distributionQuery.data).toEqual(mockRaceDistribution);
});

it("falls back to available cohorts when the selected cohort disappears", async () => {
  const { result } = setup();

  await waitFor(() => {
    expect(result.current.distributionQuery.isSuccess).toBe(true);
  });

  act(() => result.current.selectCohort("Study A"));

  await waitFor(() => {
    expect(result.current.distributionQuery.isSuccess).toBe(true);
  });

  server.use(http.get(COHORTS_URL, () => HttpResponse.json(["Study B"])));

  await act(async () => {
    await result.current.cohortsQuery.refetch();
  });

  await waitFor(() => {
    expect(result.current.availableCohorts).toEqual(["Study B"]);
    expect(result.current.selectedCohort).toBe("");
    expect(result.current.distributionQuery.data).toMatchObject([
      { name: "White", value: 35 },
      { name: "Asian", value: 10 },
    ]);
  });
});

it.each([
  { fail: false, status: "success" },
  { fail: true, status: "error" },
])(
  "disables distribution queries without cohorts ($status)",
  async ({ fail, status }) => {
    server.use(
      http.get(COHORTS_URL, () =>
        fail ? HttpResponse.error() : HttpResponse.json([]),
      ),
    );

    const fetch = vi.spyOn(globalThis, "fetch");
    const { result } = setup();

    await waitFor(() => {
      expect(result.current.cohortsQuery.status).toBe(status);
    });

    expect(result.current.availableCohorts).toEqual([]);
    expect(result.current.selectedCohort).toBe("");
    expect(result.current.distributionQuery.fetchStatus).toBe("idle");
    expect(result.current.distributionQuery.data).toBeUndefined();

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      COHORTS_URL,
      expect.objectContaining({ method: "GET" }),
    );
  },
);

it("exposes distribution errors and supports retrying", async () => {
  server.use(
    http.get(DISTRIBUTION_URL, () =>
      HttpResponse.json(
        { detail: "Race distribution unavailable" },
        { status: 503 },
      ),
    ),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.distributionQuery.isError).toBe(true);
  });

  expect(result.current.distributionQuery.error?.message).toBe(
    "Race distribution unavailable",
  );

  server.use(
    http.get(DISTRIBUTION_URL, () => HttpResponse.json(mockRaceDistribution)),
  );

  await act(async () => {
    await result.current.distributionQuery.refetch();
  });

  await waitFor(() => {
    expect(result.current.distributionQuery.isSuccess).toBe(true);
    expect(result.current.distributionQuery.data).toEqual(mockRaceDistribution);
  });
});
