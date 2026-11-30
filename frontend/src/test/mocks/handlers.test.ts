import { describe, expect, it } from "vitest";

import { fetchBiomarkerMeasurements } from "@/features/biomarkers/api";
import { fetchLongitudinalDataForCohort } from "@/features/longitudinal/api";
import { fetchChordDiagram } from "@/features/mappings/api";
import { fetchRaceDistribution } from "@/features/races/api";
import { rankCohorts } from "@/features/study-picker/api";
import { fetchMetadata } from "@/lib/api/cohorts";

import {
  mockChordData,
  mockMetadata,
  mockRaceDistribution,
  mockRankings,
} from "./handlers";

describe("Default MSW handlers", () => {
  it("returns cohort metadata", async () => {
    await expect(fetchMetadata()).resolves.toEqual(mockMetadata);
  });

  it("returns filtered biomarker measurements", async () => {
    await expect(
      fetchBiomarkerMeasurements({
        biomarker: "Age",
        cohort: "Study A",
        diagnosis: "PD",
      }),
    ).resolves.toEqual([65, 70, 75]);
  });

  it("returns cohort-specific longitudinal data", async () => {
    const data = await fetchLongitudinalDataForCohort("Age", "Study B");

    expect(data).toHaveLength(2);
    expect(data.every((row) => row.cohort === "Study B")).toBe(true);
  });

  it("returns chord diagram data", async () => {
    await expect(fetchChordDiagram("Demographics")).resolves.toEqual(
      mockChordData,
    );
  });

  it("returns aggregated race distributions", async () => {
    await expect(
      fetchRaceDistribution(["Study A", "Study B"]),
    ).resolves.toEqual(mockRaceDistribution);
  });

  it("returns cohort rankings", async () => {
    await expect(rankCohorts(["Age", "Motor score"])).resolves.toEqual(
      mockRankings,
    );
  });
});
