import { describe, expect, it } from "vitest";

import { mockMetadata, mockRankings } from "@/test/mocks/handlers";

import {
  getLongitudinalHref,
  prepareRankingRows,
  type RankingRow,
} from "./ranking";

const submittedVariables = ["Age", "Motor score"];

const sampleRow: RankingRow = {
  cohort: "Study A",
  found: "2/2 (100.0%)",
  missing: [],
  rank: 1,
  color: "#2563eb",
  accessLink: "https://example.test/study-a",
  availableVariables: ["Age", "Motor score"],
  longitudinalDataAvailable: true,
};

describe("prepareRankingRows", () => {
  it("enriches ranking results with cohort metadata", () => {
    const rows = prepareRankingRows(
      mockRankings,
      mockMetadata,
      submittedVariables,
    );

    expect(rows).toEqual([
      sampleRow,
      {
        cohort: "Study B",
        found: "1/2 (50.0%)",
        missing: ["Motor score"],
        rank: 2,
        color: "#059669",
        accessLink: null,
        availableVariables: ["Age"],
        longitudinalDataAvailable: true,
      },
    ]);
  });

  it("preserves the ranking order returned by the backend", () => {
    const rankings = mockRankings.toReversed();

    const rows = prepareRankingRows(rankings, mockMetadata, submittedVariables);

    expect(rows.map(({ cohort, rank }) => ({ cohort, rank }))).toEqual([
      { cohort: "Study B", rank: 1 },
      { cohort: "Study A", rank: 2 },
    ]);
  });

  it("handles missing cohort metadata", () => {
    const rows = prepareRankingRows(
      [
        {
          cohort: "Unknown study",
          found: "1/1 (100.0%)",
          missing: [],
        },
      ],
      mockMetadata,
      ["Age"],
    );

    expect(rows).toEqual([
      {
        cohort: "Unknown study",
        found: "1/1 (100.0%)",
        missing: [],
        rank: 1,
        color: null,
        accessLink: null,
        availableVariables: ["Age"],
        longitudinalDataAvailable: null,
      },
    ]);
  });

  it("preserves explicitly unavailable longitudinal data", () => {
    const metadata = {
      ...mockMetadata,
      "Study A": {
        ...mockMetadata["Study A"],
        longitudinalDataAvailable: false,
      },
    };

    const rows = prepareRankingRows(mockRankings, metadata, submittedVariables);

    expect(rows[0]?.longitudinalDataAvailable).toBe(false);
    expect(rows[1]?.longitudinalDataAvailable).toBe(true);
  });

  it.each([
    {
      missing: [],
      found: "3/3 (100.0%)",
      expected: ["Age", "Motor score", "Sex"],
    },
    {
      missing: ["Motor score"],
      found: "2/3 (66.67%)",
      expected: ["Age", "Sex"],
    },
    {
      missing: ["Age", "Motor score", "Sex"],
      found: "0/3 (0.0%)",
      expected: [],
    },
    {
      missing: ["  Motor score ", "", "Motor score", "Age  "],
      found: "1/3 (33.33%)",
      expected: ["Sex"],
    },
  ])(
    "determines available variables for missing values: $missing",
    ({ missing, found, expected }) => {
      const rows = prepareRankingRows(
        [
          {
            cohort: "Study A",
            found,
            missing,
          },
        ],
        mockMetadata,
        ["Age", "Motor score", "Sex"],
      );

      expect(rows[0]?.availableVariables).toEqual(expected);
    },
  );

  it("links only available variables when a missing name contains commas", () => {
    const variable = "MDS-UPDRS - Get Out of Bed, Car, or Deep Chair";
    const [row] = prepareRankingRows(
      [{ cohort: "OPDC", found: "1/2 (50.0%)", missing: [variable] }],
      { OPDC: mockMetadata["Study A"] },
      ["Age", variable],
    );

    expect(row.missing).toEqual([variable]);
    expect(row.availableVariables).toEqual(["Age"]);
    expect(getLongitudinalHref(row)).toBe(
      "/plot-longitudinal?cohort=OPDC&variables=Age",
    );
  });

  it("returns no rows for empty ranking results", () => {
    expect(prepareRankingRows([], mockMetadata, submittedVariables)).toEqual(
      [],
    );
  });

  it("handles an empty submitted variable selection", () => {
    const rows = prepareRankingRows(mockRankings, mockMetadata, []);

    expect(rows.map((row) => row.availableVariables)).toEqual([[], []]);
  });

  it("does not mutate the supplied ranking data or variables", () => {
    const ranking = Object.freeze({
      cohort: "Study A",
      found: "1/2 (50.0%)",
      missing: ["Motor score"],
    });

    const rankings = Object.freeze([ranking]);
    const variables = Object.freeze(["Age", "Motor score"]);

    const metadata = Object.freeze({
      "Study A": Object.freeze({
        ...mockMetadata["Study A"],
      }),
    });

    const rows = prepareRankingRows(rankings, metadata, variables);

    expect(rows[0]).not.toBe(ranking);

    expect(rows[0]?.availableVariables).toEqual(["Age"]);

    expect(rankings).toEqual([
      {
        cohort: "Study A",
        found: "1/2 (50.0%)",
        missing: ["Motor score"],
      },
    ]);

    expect(variables).toEqual(["Age", "Motor score"]);
  });
});

describe("getLongitudinalHref", () => {
  it("constructs a URL containing all available variables", () => {
    expect(getLongitudinalHref(sampleRow)).toBe(
      "/plot-longitudinal?cohort=Study+A&variables=Age&variables=Motor+score",
    );
  });

  it("supports a single available variable", () => {
    const row: RankingRow = {
      ...sampleRow,
      availableVariables: ["Age"],
    };

    expect(getLongitudinalHref(row)).toBe(
      "/plot-longitudinal?cohort=Study+A&variables=Age",
    );
  });

  it("correctly encodes special characters and Unicode", () => {
    const row: RankingRow = {
      ...sampleRow,
      cohort: "Study A & B (München)",
      availableVariables: [
        "UPDRS III / Total Score",
        "Age + follow-up",
        "α-synuclein (%)",
      ],
    };

    const href = getLongitudinalHref(row);

    expect(href).not.toBeNull();

    const url = new URL(href ?? "", "https://example.test");

    expect(url.pathname).toBe("/plot-longitudinal");

    expect(url.searchParams.get("cohort")).toBe("Study A & B (München)");

    expect(url.searchParams.getAll("variables")).toEqual([
      "UPDRS III / Total Score",
      "Age + follow-up",
      "α-synuclein (%)",
    ]);
  });

  it.each([
    {
      longitudinalDataAvailable: false,
      availableVariables: ["Age"],
    },
    {
      longitudinalDataAvailable: null,
      availableVariables: ["Age"],
    },
    {
      longitudinalDataAvailable: true,
      availableVariables: [],
    },
  ])(
    "returns no URL when longitudinal navigation is unavailable: %j",
    (overrides) => {
      const row: RankingRow = {
        ...sampleRow,
        ...overrides,
      };

      expect(getLongitudinalHref(row)).toBeNull();
    },
  );
});
