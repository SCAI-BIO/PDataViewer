// @vitest-environment jsdom

import { renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";

import { mockMetadata, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import { useHomeStatistics } from "./useHomeStatistics";

const expectedStatistics = [
  { label: "Cohorts", value: 2 },
  { label: "Participants", value: 150 },
  { label: "Variables Mapped", value: 2 },
  { label: "Compared Modalities", value: 2 },
];

function setup() {
  const { wrapper } = createTestWrapper({ route: null });

  return renderHook(useHomeStatistics, { wrapper });
}

it("loads and aggregates homepage statistics", async () => {
  const { result } = setup();

  expect(result.current.isLoading).toBe(true);
  expect(result.current.statistics.every(({ value }) => value === null)).toBe(
    true,
  );

  await waitFor(() => {
    expect(result.current.isLoading).toBe(false);
  });

  expect(result.current.statistics).toEqual(expectedStatistics);
  expect(result.current.error).toBeNull();
});

it("excludes unreported participant counts from the total", async () => {
  server.use(
    http.get(`${TEST_API_URL}/cohorts/metadata`, () =>
      HttpResponse.json({
        ...mockMetadata,
        "Study B": {
          ...mockMetadata["Study B"],
          participants: null,
        },
      }),
    ),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.isLoading).toBe(false);
  });

  expect(result.current.statistics).toContainEqual({
    label: "Participants",
    value: 100,
  });
});

it("returns zero for successfully loaded empty datasets", async () => {
  server.use(
    http.get(`${TEST_API_URL}/cohorts/`, () => HttpResponse.json([])),
    http.get(`${TEST_API_URL}/cohorts/metadata`, () => HttpResponse.json({})),
    http.get(`${TEST_API_URL}/cdm/variables`, () => HttpResponse.json([])),
    http.get(`${TEST_API_URL}/cdm/modalities`, () => HttpResponse.json([])),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.isLoading).toBe(false);
  });

  expect(result.current.statistics).toEqual(
    expectedStatistics.map((statistic) => ({
      ...statistic,
      value: 0,
    })),
  );

  expect(result.current.error).toBeNull();
});

it.each([
  { path: "/cohorts/", label: "Cohorts" },
  { path: "/cohorts/metadata", label: "Participants" },
  { path: "/cdm/variables", label: "Variables Mapped" },
  { path: "/cdm/modalities", label: "Compared Modalities" },
])(
  "preserves successful statistics when $label fails",
  async ({ path, label }) => {
    server.use(
      http.get(`${TEST_API_URL}${path}`, () =>
        HttpResponse.json(
          { detail: "Statistics unavailable" },
          { status: 503 },
        ),
      ),
    );

    const { result } = setup();

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.error?.message).toBe("Statistics unavailable");

    expect(result.current.statistics).toEqual(
      expectedStatistics.map((statistic) => ({
        ...statistic,
        value: statistic.label === label ? null : statistic.value,
      })),
    );
  },
);
