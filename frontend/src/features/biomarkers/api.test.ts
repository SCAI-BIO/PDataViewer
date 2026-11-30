import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import {
  fetchBiomarkers,
  fetchBiomarkerCohorts,
  fetchBiomarkerDiagnoses,
  fetchBiomarkerMeasurements,
} from "./api";

const biomarker = "α-synuclein + A/B (%)";
const query = "biomarker=%CE%B1-synuclein+%2B+A%2FB+%28%25%29";

it.each([
  {
    name: "fetchBiomarkers",
    fetchData: fetchBiomarkers,
    path: "/biomarkers/",
    handlerPath: "/biomarkers/",
    expected: ["Age", "Motor score"],
  },
  {
    name: "fetchBiomarkerCohorts",
    fetchData: (signal: AbortSignal) =>
      fetchBiomarkerCohorts(biomarker, signal),
    path: `/biomarkers/cohorts?${query}`,
    handlerPath: "/biomarkers/cohorts",
    expected: ["Study A", "Study B"],
  },
  {
    name: "fetchBiomarkerDiagnoses",
    fetchData: (signal: AbortSignal) =>
      fetchBiomarkerDiagnoses(biomarker, signal),
    path: `/biomarkers/diagnoses?${query}`,
    handlerPath: "/biomarkers/diagnoses",
    expected: ["Study A (PD Group)", "Study A (Complete)"],
  },
  {
    name: "fetchBiomarkerMeasurements",
    fetchData: (signal: AbortSignal) =>
      fetchBiomarkerMeasurements(
        {
          biomarker,
          cohort: "Study A & B (München)",
          diagnosis: "At risk + PD #1",
        },
        signal,
      ),
    path:
      "/biomarkers/cohorts/Study%20A%20%26%20B%20(M%C3%BCnchen)" +
      `/diagnoses/At%20risk%20%2B%20PD%20%231?${query}`,
    handlerPath: "/biomarkers/cohorts/:cohort/diagnoses/:diagnosis",
    expected: [-1.25, 0, 2.5, 2.5, 10.75],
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
