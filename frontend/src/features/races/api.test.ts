import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import {
  mockCohorts,
  mockRaceDistribution,
  TEST_API_URL,
} from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import { fetchRaceCohorts, fetchRaceDistribution } from "./api";

it("retrieves available cohorts and forwards the abort signal", async () => {
  const controller = new AbortController();
  const fetch = vi.spyOn(globalThis, "fetch");

  await expect(fetchRaceCohorts(controller.signal)).resolves.toEqual(
    mockCohorts,
  );

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/races/cohorts`,
    expect.objectContaining({
      method: "GET",
      signal: controller.signal,
    }),
  );
});

it.each([
  {
    cohorts: [],
    query: "",
  },
  {
    cohorts: ["Study A", "Study B & C (München)"],
    query: "cohorts=Study+A&cohorts=Study+B+%26+C+%28M%C3%BCnchen%29",
  },
])("retrieves race distributions for $cohorts", async ({ cohorts, query }) => {
  const controller = new AbortController();
  const fetch = vi.spyOn(globalThis, "fetch");

  server.use(
    http.get(`${TEST_API_URL}/races/distribution`, () =>
      HttpResponse.json(mockRaceDistribution),
    ),
  );

  await expect(
    fetchRaceDistribution(cohorts, controller.signal),
  ).resolves.toEqual(mockRaceDistribution);

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/races/distribution?${query}`,
    expect.objectContaining({
      method: "GET",
      signal: controller.signal,
    }),
  );
});
