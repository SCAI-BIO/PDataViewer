import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import {
  fetchLongitudinalData,
  fetchLongitudinalDataForCohort,
  fetchLongitudinalVariables,
} from "./api";
import type { LongitudinalData } from "./types";

const variable = "UPDRS III + α (%) #1";
const cohort = "Study A & B (München)";

const encodedVariable = "UPDRS%20III%20%2B%20%CE%B1%20(%25)%20%231";
const encodedCohort = "Study%20A%20%26%20B%20(M%C3%BCnchen)";

const measurements = [
  {
    months: 12,
    cohort,
    patientCount: 0,
    totalPatientCount: 100,
  },
  {
    months: 1.5,
    cohort,
    patientCount: 75,
    totalPatientCount: 100,
  },
  {
    months: 6,
    cohort,
    patientCount: 120,
    totalPatientCount: 100,
  },
] satisfies LongitudinalData[];

it.each([
  {
    name: "fetchLongitudinalVariables",
    fetchData: fetchLongitudinalVariables,
    path: "/longitudinal/",
    handlerPath: "/longitudinal/",
    expected: ["Age", "Study Visit"],
  },
  {
    name: "fetchLongitudinalData",
    fetchData: (signal: AbortSignal) => fetchLongitudinalData(variable, signal),
    path: `/longitudinal/${encodedVariable}`,
    handlerPath: "/longitudinal/:variable",
    expected: measurements,
  },
  {
    name: "fetchLongitudinalDataForCohort",
    fetchData: (signal: AbortSignal) =>
      fetchLongitudinalDataForCohort(variable, cohort, signal),
    path: `/longitudinal/${encodedVariable}/${encodedCohort}`,
    handlerPath: "/longitudinal/:variable/:cohort",
    expected: measurements,
  },
])(
  "$name retrieves data with encoded parameters",
  async ({ fetchData, path, handlerPath, expected }) => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch");

    server.use(
      http.get(`${TEST_API_URL}${handlerPath}`, () =>
        HttpResponse.json(expected),
      ),
    );

    await expect(fetchData(controller.signal)).resolves.toEqual(expected);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}${path}`,
      expect.objectContaining({
        method: "GET",
        signal: controller.signal,
      }),
    );
  },
);
