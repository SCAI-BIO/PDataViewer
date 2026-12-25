// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { mockBiomarkers, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import { useBiomarkers } from "./useBiomarkers";

const MEASUREMENTS_URL = `${TEST_API_URL}/biomarkers/cohorts/:cohort/diagnoses/:diagnosis`;

const HC = "Study A (HC Group)";
const PD = "Study A (PD Group)";
const COMPLETE = "Study A (Complete)";
const STUDY_B_PD = "Study B (PD Group)";

function setup(route = "/biomarkers") {
  const { wrapper } = createTestWrapper({ route });

  return renderHook(useBiomarkers, { wrapper });
}

it("loads biomarkers and manages dependent selections", async () => {
  const { result } = setup();

  await waitFor(() => {
    expect(result.current.availableBiomarkers).toEqual(mockBiomarkers);
    expect(result.current.cohortColors).toEqual({
      "Study A": "#2563eb",
      "Study B": "#059669",
    });
  });

  expect(result.current.selectedBiomarker).toBe("");
  expect(result.current.cohortsQuery.fetchStatus).toBe("idle");
  expect(result.current.diagnosesQuery.fetchStatus).toBe("idle");
  expect(result.current.measurementQueries).toEqual([]);

  act(() => result.current.selectBiomarker(" Age "));

  expect(result.current.selectedBiomarker).toBe("Age");
  expect(result.current.isLoadingDiagnosisOptions).toBe(true);

  await waitFor(() => {
    expect(result.current.availableDiagnosisLabels).toEqual([
      HC,
      PD,
      COMPLETE,
      STUDY_B_PD,
    ]);
  });

  act(() => {
    result.current.updateSelectedDiagnosisLabels([
      PD,
      COMPLETE,
      PD,
      "Invalid group",
    ]);
  });

  expect(result.current.selectedDiagnosisLabels).toEqual([PD, COMPLETE]);
  expect(result.current.isLoadingMeasurements).toBe(true);

  await waitFor(() => {
    expect(result.current.distributions).toEqual([
      {
        label: PD,
        cohort: "Study A",
        diagnosis: "PD",
        values: [65, 70, 75],
      },
      {
        label: COMPLETE,
        cohort: "Study A",
        diagnosis: "Complete",
        values: [50, 55, 60, 65, 70, 75],
      },
    ]);
    expect(result.current.isFetchingMeasurements).toBe(false);
  });

  // Equivalent selections must preserve the current results.
  act(() => result.current.selectBiomarker("Age"));
  act(() => result.current.updateSelectedDiagnosisLabels([PD, COMPLETE]));

  expect(result.current.selectedDiagnosisLabels).toEqual([PD, COMPLETE]);
  expect(result.current.distributions).toHaveLength(2);

  // Changing the biomarker resets the previous diagnosis selection.
  act(() => result.current.selectBiomarker("Motor score"));

  expect(result.current.selectedDiagnosisLabels).toEqual([]);
  expect(result.current.distributions).toEqual([]);

  await waitFor(() => {
    expect(result.current.availableDiagnosisLabels).toEqual([PD]);
  });

  act(() => result.current.updateSelectedDiagnosisLabels([PD]));

  await waitFor(() => {
    expect(result.current.distributions).toEqual([
      {
        label: PD,
        cohort: "Study A",
        diagnosis: "PD",
        values: [10, 20, 30],
      },
    ]);
  });

  act(() => result.current.selectBiomarker(" "));

  expect(result.current.selectedBiomarker).toBe("");
  expect(result.current.selectedDiagnosisLabels).toEqual([]);
  expect(result.current.distributions).toEqual([]);
  expect(result.current.measurementQueries).toEqual([]);
});

it("preserves successful groups and retries only failed measurements", async () => {
  server.use(
    http.get(MEASUREMENTS_URL, ({ params }) => {
      if (params.diagnosis === "HC") {
        return HttpResponse.json([50, 55, 60]);
      }

      if (params.cohort === "Study B") {
        return HttpResponse.json([]);
      }

      return HttpResponse.json(
        { detail: "Measurements unavailable" },
        { status: 503 },
      );
    }),
  );

  const { result } = setup();

  act(() => result.current.selectBiomarker("Age"));

  await waitFor(() => {
    expect(result.current.availableDiagnosisLabels).toContain(STUDY_B_PD);
  });

  act(() => {
    result.current.updateSelectedDiagnosisLabels([HC, PD, STUDY_B_PD]);
  });

  await waitFor(() => {
    expect(result.current.distributions).toEqual([
      {
        label: HC,
        cohort: "Study A",
        diagnosis: "HC",
        values: [50, 55, 60],
      },
    ]);

    expect(result.current.failedGroups).toEqual([
      { label: PD, message: "Measurements unavailable" },
    ]);

    expect(result.current.unavailableGroups).toEqual([STUDY_B_PD]);
    expect(result.current.isFetchingMeasurements).toBe(false);
  });

  server.use(http.get(MEASUREMENTS_URL, () => HttpResponse.json([65, 70, 75])));

  const fetch = vi.spyOn(globalThis, "fetch");

  act(() => result.current.retryFailedMeasurements());

  await waitFor(() => {
    expect(result.current.failedGroups).toEqual([]);
    expect(result.current.distributions).toHaveLength(2);
    expect(result.current.isFetchingMeasurements).toBe(false);
  });

  expect(result.current.unavailableGroups).toEqual([STUDY_B_PD]);

  expect(result.current.distributions[1]).toMatchObject({
    label: PD,
    values: [65, 70, 75],
  });

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/biomarkers/cohorts/Study%20A/diagnoses/PD?biomarker=Age`,
    expect.objectContaining({ method: "GET" }),
  );
});

it("provides fallback data when initial queries fail", async () => {
  server.use(
    http.get(`${TEST_API_URL}/biomarkers/`, () => HttpResponse.error()),
    http.get(`${TEST_API_URL}/cohorts/metadata`, () => HttpResponse.error()),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.biomarkersQuery.isError).toBe(true);
    expect(result.current.metadataQuery.isError).toBe(true);
  });

  expect(result.current.availableBiomarkers).toEqual([]);
  expect(result.current.cohortColors).toEqual({});
});

it("does not request measurements when diagnosis options fail", async () => {
  server.use(
    http.get(`${TEST_API_URL}/biomarkers/diagnoses`, () =>
      HttpResponse.error(),
    ),
  );

  const { result } = setup();

  act(() => result.current.selectBiomarker("Age"));

  await waitFor(() => {
    expect(result.current.cohortsQuery.isSuccess).toBe(true);
    expect(result.current.diagnosesQuery.isError).toBe(true);
  });

  expect(result.current.availableDiagnosisLabels).toEqual([]);
  expect(result.current.isLoadingDiagnosisOptions).toBe(false);
  expect(result.current.measurementQueries).toEqual([]);
});

it("restores only distinct available diagnosis groups in link order", async () => {
  const params = new URLSearchParams({ biomarker: "Age" });
  for (const label of [PD, "Removed", PD, HC])
    params.append("diagnosis", label);
  const { result } = setup(`/biomarkers?${params}`);
  await waitFor(() => expect(result.current.distributions).toHaveLength(2));
  expect(result.current.selectedDiagnosisLabels).toEqual([PD, HC]);
  expect(result.current.measurementQueries).toHaveLength(2);
});
