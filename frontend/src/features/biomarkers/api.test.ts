import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import {
  fetchBiomarkers,
  fetchBiomarkerCohorts,
  fetchBiomarkerDiagnoses,
  fetchBiomarkerMeasurements,
} from "./api";

const MEASUREMENTS_PATH = "/biomarkers/cohorts/:cohort/diagnoses/:diagnosis";

const measurementRequest = {
  biomarker: "Age",
  cohort: "Study A",
  diagnosis: "PD",
};

describe.each([
  {
    name: "fetchBiomarkers",
    fetchData: fetchBiomarkers,
    path: "/biomarkers/",
    handlerPath: "/biomarkers/",
    expected: ["Age", "Motor score"],
  },
  {
    name: "fetchBiomarkerCohorts",
    fetchData: (signal?: AbortSignal) => fetchBiomarkerCohorts("Age", signal),
    path: "/biomarkers/cohorts?biomarker=Age",
    handlerPath: "/biomarkers/cohorts",
    expected: ["Study A", "Study B"],
  },
  {
    name: "fetchBiomarkerDiagnoses",
    fetchData: (signal?: AbortSignal) => fetchBiomarkerDiagnoses("Age", signal),
    path: "/biomarkers/diagnoses?biomarker=Age",
    handlerPath: "/biomarkers/diagnoses",
    expected: [
      "Study A (HC Group)",
      "Study A (PD Group)",
      "Study A (Complete)",
      "Study B (PD Group)",
    ],
  },
  {
    name: "fetchBiomarkerMeasurements",
    fetchData: (signal?: AbortSignal) =>
      fetchBiomarkerMeasurements(measurementRequest, signal),
    path: "/biomarkers/cohorts/Study%20A/diagnoses/PD?biomarker=Age",
    handlerPath: MEASUREMENTS_PATH,
    expected: [65, 70, 75],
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
          { detail: "Biomarker data unavailable" },
          { status: 503 },
        );
      }),
    );

    const request = fetchData();

    await expect(request).rejects.toBeInstanceOf(ApiError);

    await expect(request).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      message: "Biomarker data unavailable",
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

describe("biomarker cohort and diagnosis filtering", () => {
  it("retrieves options for the requested biomarker", async () => {
    await expect(fetchBiomarkerCohorts("Motor score")).resolves.toEqual([
      "Study A",
    ]);

    await expect(fetchBiomarkerDiagnoses("Motor score")).resolves.toEqual([
      "Study A (PD Group)",
    ]);
  });

  it("returns no options for an unknown biomarker", async () => {
    await expect(fetchBiomarkerCohorts("Unknown biomarker")).resolves.toEqual(
      [],
    );

    await expect(fetchBiomarkerDiagnoses("Unknown biomarker")).resolves.toEqual(
      [],
    );
  });
});

describe("biomarker measurement filtering", () => {
  it.each([
    {
      biomarker: "Age",
      cohort: "Study A",
      diagnosis: "HC",
      expected: [50, 55, 60],
    },
    {
      biomarker: "Age",
      cohort: "Study A",
      diagnosis: "Complete",
      expected: [50, 55, 60, 65, 70, 75],
    },
    {
      biomarker: "Age",
      cohort: "Study B",
      diagnosis: "PD",
      expected: [60, 65, 70],
    },
    {
      biomarker: "Motor score",
      cohort: "Study A",
      diagnosis: "PD",
      expected: [10, 20, 30],
    },
    {
      biomarker: "Age",
      cohort: "Study B",
      diagnosis: "HC",
      expected: [],
    },
    {
      biomarker: "Unknown biomarker",
      cohort: "Study A",
      diagnosis: "PD",
      expected: [],
    },
    {
      biomarker: "Age",
      cohort: "Unknown study",
      diagnosis: "PD",
      expected: [],
    },
  ])(
    "retrieves $biomarker measurements for $cohort ($diagnosis)",
    async ({ biomarker, cohort, diagnosis, expected }) => {
      await expect(
        fetchBiomarkerMeasurements({
          biomarker,
          cohort,
          diagnosis,
        }),
      ).resolves.toEqual(expected);
    },
  );

  it("preserves negative, zero, fractional and repeated measurements", async () => {
    const measurements = [-1.25, 0, 2.5, 2.5, 10.75];

    server.use(
      http.get(`${TEST_API_URL}${MEASUREMENTS_PATH}`, () => {
        return HttpResponse.json(measurements);
      }),
    );

    await expect(
      fetchBiomarkerMeasurements(measurementRequest),
    ).resolves.toEqual(measurements);
  });
});

describe("biomarker URL encoding", () => {
  const biomarker = "α-synuclein + A/B (%)";

  const encodedBiomarker = "%CE%B1-synuclein+%2B+A%2FB+%28%25%29";

  it.each([
    {
      fetchData: fetchBiomarkerCohorts,
      path: "/biomarkers/cohorts",
      expected: ["Study A"],
    },
    {
      fetchData: fetchBiomarkerDiagnoses,
      path: "/biomarkers/diagnoses",
      expected: ["Study A (PD Group)"],
    },
  ])(
    "encodes biomarker query parameters for $path",
    async ({ fetchData, path, expected }) => {
      const fetch = vi.spyOn(globalThis, "fetch");

      server.use(
        http.get(`${TEST_API_URL}${path}`, () => {
          return HttpResponse.json(expected);
        }),
      );

      await expect(fetchData(biomarker)).resolves.toEqual(expected);

      expect(fetch).toHaveBeenCalledExactlyOnceWith(
        `${TEST_API_URL}${path}?biomarker=${encodedBiomarker}`,
        expect.objectContaining({
          method: "GET",
        }),
      );
    },
  );

  it("encodes cohort and diagnosis path segments independently", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    server.use(
      http.get(`${TEST_API_URL}${MEASUREMENTS_PATH}`, () => {
        return HttpResponse.json([1.5, 2.5]);
      }),
    );

    await expect(
      fetchBiomarkerMeasurements({
        biomarker,
        cohort: "Study A & B (München)",
        diagnosis: "At risk + PD #1",
      }),
    ).resolves.toEqual([1.5, 2.5]);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}/biomarkers/cohorts/` +
        "Study%20A%20%26%20B%20(M%C3%BCnchen)" +
        "/diagnoses/At%20risk%20%2B%20PD%20%231" +
        `?biomarker=${encodedBiomarker}`,
      expect.objectContaining({
        method: "GET",
      }),
    );
  });
});
