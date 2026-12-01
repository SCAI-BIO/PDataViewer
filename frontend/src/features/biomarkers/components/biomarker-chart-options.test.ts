import { describe, expect, it } from "vitest";

import { getFormatter } from "@/test/chart-utils";

import type { BiomarkerDistribution } from "../types";
import {
  buildBiomarkerChartOptions,
  prepareBiomarkerDistributions,
} from "./biomarker-chart-options";

function distribution(
  cohort: string,
  values: readonly number[],
  label = cohort,
): BiomarkerDistribution {
  return { cohort, diagnosis: "PD", label, values };
}

const distributions = [
  distribution("Study A", [1, 2, 3, 4, 5, 100]),
  distribution("Study B", [-6, 0, 0, 0, 0, 0], '<Study B> & "PD"'),
  distribution("Study C", [42]),
];

const groups = prepareBiomarkerDistributions(distributions, {
  "Study A": "#123456",
});

describe("prepareBiomarkerDistributions", () => {
  it("excludes invalid distributions and measurements", () => {
    const prepared = prepareBiomarkerDistributions([
      distribution("Empty", []),
      distribution("Invalid", [NaN, Infinity]),
      distribution("Valid", [3, NaN, 1, 2]),
    ]);

    expect(prepared).toMatchObject([
      {
        cohort: "Valid",
        stats: {
          n: 3,
          excludedCount: 1,
          values: [1, 2, 3],
          median: 2,
        },
      },
    ]);
  });

  it("assigns consistent cohort colors independently of input order", () => {
    const input = [distributions[1], distributions[0], distributions[1]];

    const colors = { "Study A": "#123456" };

    expect(
      prepareBiomarkerDistributions(input, colors).map((group) => group.color),
    ).toEqual(["#d97706", "#123456", "#d97706"]);

    expect(
      prepareBiomarkerDistributions(input.toReversed(), colors).map(
        (group) => group.color,
      ),
    ).toEqual(["#d97706", "#123456", "#d97706"]);
  });

  it("cycles the fallback palette", () => {
    const prepared = prepareBiomarkerDistributions(
      Array.from({ length: 9 }, (_, i) => distribution(`Study ${i}`, [1])),
    );

    expect(new Set(prepared.map((group) => group.color)).size).toBe(8);
    expect(prepared[8].color).toBe(prepared[0].color);
  });
});

describe("buildBiomarkerChartOptions", () => {
  it("constructs boxplots and outlier coordinates", () => {
    const options = buildBiomarkerChartOptions(groups);

    expect(options.series).toMatchObject([
      {
        type: "boxplot",
        data: [
          { value: [1, 2, 3.5, 5, 5], itemStyle: { color: "#123456" } },
          { value: [0, 0, 0, 0, 0], itemStyle: { color: "#d97706" } },
          { value: [42, 42, 42, 42, 42] },
        ],
      },
      {
        type: "scatter",
        data: [{ value: [0, 100] }, { value: [1, -6] }],
      },
    ]);

    expect(options.xAxis).toMatchObject({
      data: distributions.map((group) => group.label),
    });
  });

  it("handles empty datasets", () => {
    expect(
      buildBiomarkerChartOptions(prepareBiomarkerDistributions([])),
    ).toMatchObject({
      series: [{ data: [] }, { data: [] }],
      xAxis: { data: [] },
    });
  });

  it.each([
    { compact: false, limit: 22 },
    { compact: true, limit: 16 },
  ])("truncates axis labels with compact=$compact", ({ compact, limit }) => {
    const options = buildBiomarkerChartOptions(groups, compact, "Age");

    expect(options.aria).toMatchObject({
      enabled: true,
      label: {
        description: expect.stringContaining("Age"),
      },
    });

    const axis = options.xAxis;

    if (!axis || Array.isArray(axis)) {
      throw new Error("Expected a single x-axis configuration");
    }

    const format = getFormatter(axis.axisLabel);

    expect(format("A".repeat(limit))).toBe("A".repeat(limit));
    expect(format("A".repeat(limit + 1))).toBe(`${"A".repeat(limit - 3)}...`);
  });
});

describe("biomarker tooltip", () => {
  const format = getFormatter(buildBiomarkerChartOptions(groups).tooltip);

  it("formats statistics and escapes group labels", () => {
    expect(format({ seriesIndex: 0, dataIndex: 1 })).toBe(
      [
        "<strong>&lt;Study B&gt; &amp; &quot;PD&quot;</strong>",
        "Participants: 6",
        "Median: 0",
        "Q1: 0",
        "Q3: 0",
        "Whiskers: 0 - 0",
        "Mean: -1",
        "SD: 2.4495",
        "Outliers: 1",
      ].join("<br>"),
    );
  });

  it("formats outliers and unavailable standard deviations", () => {
    expect(format({ seriesIndex: 1, dataIndex: 0, value: [1, -6] })).toBe(
      "<strong>&lt;Study B&gt; &amp; &quot;PD&quot;</strong>" +
        "<br>Measurement: -6<br>Outlier",
    );

    expect(format({ seriesIndex: 0, dataIndex: 2 })).toContain("SD: N/R");
  });

  it.each([
    null,
    "invalid",
    { dataIndex: 0 },
    { seriesIndex: 0 },
    { seriesIndex: "0", dataIndex: 0 },
    { seriesIndex: 0, dataIndex: "0" },
    { seriesIndex: 0, dataIndex: 99 },
    { seriesIndex: 1, dataIndex: 0 },
    { seriesIndex: 1, dataIndex: 0, value: 100 },
    { seriesIndex: 1, dataIndex: 0, value: ["0", 6] },
    { seriesIndex: 1, dataIndex: 0, value: [0, "6"] },
    { seriesIndex: 1, dataIndex: 0, value: [99, 6] },
  ])("rejects invalid tooltip parameters: %j", (params) => {
    expect(format(params)).toBe("");
  });
});
