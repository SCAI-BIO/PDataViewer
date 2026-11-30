import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import {
  mockLongitudinalData,
  mockLongitudinalVariables,
  TEST_API_URL,
} from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import {
  fetchLongitudinalData,
  fetchLongitudinalDataForCohort,
  fetchLongitudinalVariables,
} from "./api";
import type { LongitudinalData } from "./types";

const VARIABLE_PATH = "/longitudinal/:variable";
const COHORT_PATH = "/longitudinal/:variable/:cohort";

const studyAData = mockLongitudinalData.filter(
  (row) => row.cohort === "Study A",
);

describe.each([
  {
    name: "fetchLongitudinalVariables",
    fetchData: fetchLongitudinalVariables,
    path: "/longitudinal/",
    handlerPath: "/longitudinal/",
    expected: mockLongitudinalVariables,
  },
  {
    name: "fetchLongitudinalData",
    fetchData: (signal?: AbortSignal) => fetchLongitudinalData("Age", signal),
    path: "/longitudinal/Age",
    handlerPath: VARIABLE_PATH,
    expected: mockLongitudinalData,
  },
  {
    name: "fetchLongitudinalDataForCohort",
    fetchData: (signal?: AbortSignal) =>
      fetchLongitudinalDataForCohort("Age", "Study A", signal),
    path: "/longitudinal/Age/Study%20A",
    handlerPath: COHORT_PATH,
    expected: studyAData,
  },
])("$name", ({ fetchData, path, handlerPath, expected }) => {
  it("retrieves data from the correct endpoint", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    await expect(fetchData()).resolves.toEqual(expected);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}${path}`,
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("handles empty datasets", async () => {
    server.use(
      http.get(`${TEST_API_URL}${handlerPath}`, () => {
        return HttpResponse.json([]);
      }),
    );

    await expect(fetchData()).resolves.toEqual([]);
  });

  it("propagates API errors", async () => {
    server.use(
      http.get(`${TEST_API_URL}${handlerPath}`, () => {
        return HttpResponse.json(
          { detail: "Longitudinal data unavailable" },
          { status: 503 },
        );
      }),
    );

    const request = fetchData();

    await expect(request).rejects.toBeInstanceOf(ApiError);

    await expect(request).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      message: "Longitudinal data unavailable",
    });
  });

  it("forwards the abort signal", async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch");

    await expect(fetchData(controller.signal)).resolves.toEqual(expected);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}${path}`,
      expect.objectContaining({
        method: "GET",
        signal: controller.signal,
      }),
    );
  });
});

describe("longitudinal variable retrieval", () => {
  it("preserves variable names and backend ordering", async () => {
    const variables = [
      "Study Visit",
      "UPDRS III - Total Score",
      "Age",
      "α-synuclein",
    ];

    server.use(
      http.get(`${TEST_API_URL}/longitudinal/`, () => {
        return HttpResponse.json(variables);
      }),
    );

    await expect(fetchLongitudinalVariables()).resolves.toEqual(variables);
  });

  it("retrieves measurements for the Study Visit variable", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    await expect(fetchLongitudinalData("Study Visit")).resolves.toEqual(
      mockLongitudinalData,
    );

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}/longitudinal/Study%20Visit`,
      expect.objectContaining({
        method: "GET",
      }),
    );
  });
});

describe("longitudinal measurement filtering", () => {
  it("retrieves measurements for an individual cohort", async () => {
    await expect(
      fetchLongitudinalDataForCohort("Age", "Study B"),
    ).resolves.toEqual([
      {
        months: 0,
        cohort: "Study B",
        patientCount: 40,
        totalPatientCount: 50,
      },
      {
        months: 6,
        cohort: "Study B",
        patientCount: 30,
        totalPatientCount: 50,
      },
    ]);
  });

  it("returns no measurements for an unknown variable", async () => {
    await expect(fetchLongitudinalData("Unknown variable")).resolves.toEqual(
      [],
    );
  });

  it("returns no measurements for an unknown cohort", async () => {
    await expect(
      fetchLongitudinalDataForCohort("Age", "Unknown study"),
    ).resolves.toEqual([]);
  });

  it("returns no cohort measurements for an unknown variable", async () => {
    await expect(
      fetchLongitudinalDataForCohort("Unknown variable", "Study A"),
    ).resolves.toEqual([]);
  });
});

describe.each([
  {
    name: "fetchLongitudinalData",
    fetchData: () => fetchLongitudinalData("Age"),
    handlerPath: VARIABLE_PATH,
  },
  {
    name: "fetchLongitudinalDataForCohort",
    fetchData: () => fetchLongitudinalDataForCohort("Age", "Study A"),
    handlerPath: COHORT_PATH,
  },
])("$name measurement preservation", ({ fetchData, handlerPath }) => {
  it("preserves visit times, participant counts and response ordering", async () => {
    const measurements = [
      {
        months: 12,
        cohort: "Study A",
        patientCount: 0,
        totalPatientCount: 100,
      },
      {
        months: 0,
        cohort: "Study A",
        patientCount: 100,
        totalPatientCount: 100,
      },
      {
        months: 1.5,
        cohort: "Study A",
        patientCount: 75,
        totalPatientCount: 100,
      },
      {
        months: 6,
        cohort: "Study A",
        patientCount: 120,
        totalPatientCount: 100,
      },
    ] satisfies LongitudinalData[];

    server.use(
      http.get(`${TEST_API_URL}${handlerPath}`, () => {
        return HttpResponse.json(measurements);
      }),
    );

    await expect(fetchData()).resolves.toEqual(measurements);
  });
});

describe("longitudinal URL encoding", () => {
  const variable = "UPDRS III + α (%) #1";

  const encodedVariable = "UPDRS%20III%20%2B%20%CE%B1%20(%25)%20%231";

  it("encodes the variable path segment", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    server.use(
      http.get(`${TEST_API_URL}${VARIABLE_PATH}`, () => {
        return HttpResponse.json(mockLongitudinalData);
      }),
    );

    await expect(fetchLongitudinalData(variable)).resolves.toEqual(
      mockLongitudinalData,
    );

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}/longitudinal/${encodedVariable}`,
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("encodes variable and cohort path segments independently", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    const cohort = "Study A & B (München)";

    const measurements = [
      {
        months: 0,
        cohort,
        patientCount: 80,
        totalPatientCount: 100,
      },
    ] satisfies LongitudinalData[];

    server.use(
      http.get(`${TEST_API_URL}${COHORT_PATH}`, () => {
        return HttpResponse.json(measurements);
      }),
    );

    await expect(
      fetchLongitudinalDataForCohort(variable, cohort),
    ).resolves.toEqual(measurements);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}/longitudinal/${encodedVariable}/` +
        "Study%20A%20%26%20B%20(M%C3%BCnchen)",
      expect.objectContaining({
        method: "GET",
      }),
    );
  });
});
