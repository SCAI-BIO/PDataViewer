import { describe, expect, it } from "vitest";

import type { BiomarkerDistribution } from "../types";

import {
  buildBiomarkerChartOptions,
  prepareBiomarkerDistributions,
  type BiomarkerChartOption,
} from "./biomarker-chart-options";

function sample(
  overrides: Partial<BiomarkerDistribution> = {},
): BiomarkerDistribution {
  return {
    label: "Study A (PD Group)",
    cohort: "Study A",
    diagnosis: "PD",
    values: [1, 2, 3, 4, 5, 100],
    ...overrides,
  };
}

function getFormatter(option: unknown) {
  if (
    typeof option !== "object" ||
    option === null ||
    !("formatter" in option) ||
    typeof option.formatter !== "function"
  ) {
    throw new Error("Expected a callable chart formatter");
  }

  const formatter = option.formatter;

  return (params: unknown): unknown =>
    Reflect.apply(formatter, undefined, [params]);
}

function getAxisLabelFormatter(options: BiomarkerChartOption) {
  const axis = options.xAxis;

  if (!axis || Array.isArray(axis)) {
    throw new Error("Expected a single x-axis configuration");
  }

  return getFormatter(axis.axisLabel);
}

function createTooltipGroups() {
  return prepareBiomarkerDistributions([
    sample({
      label: '<Study A> & "PD"',
      values: [0, 0, 0, 0, 0, 6],
    }),
    sample({
      label: "Study B (PD Group)",
      cohort: "Study B",
      values: [42],
    }),
  ]);
}

describe("prepareBiomarkerDistributions", () => {
  it("excludes invalid distributions and nonfinite measurements", () => {
    const distributions = [
      sample({
        label: "Empty distribution",
        values: [],
      }),
      sample({
        label: "Invalid distribution",
        values: [NaN, Infinity, -Infinity],
      }),
      sample({
        label: "Valid distribution",
        values: [3, NaN, 1, Infinity, 2],
      }),
    ];

    const prepared = prepareBiomarkerDistributions(distributions);

    expect(prepared).toHaveLength(1);

    expect(prepared[0]).toMatchObject({
      label: "Valid distribution",
      stats: {
        n: 3,
        excludedCount: 2,
        median: 2,
        values: [1, 2, 3],
      },
    });

    expect(distributions[2].values).toEqual([3, NaN, 1, Infinity, 2]);
  });

  it("uses metadata colors and consistent fallback colors", () => {
    const distributions = [
      sample({
        cohort: "Study B",
        label: "Study B (PD Group)",
      }),
      sample({
        cohort: "Study A",
        label: "Study A (PD Group)",
      }),
      sample({
        cohort: "Study B",
        diagnosis: "HC",
        label: "Study B (HC Group)",
      }),
    ];

    const prepared = prepareBiomarkerDistributions(distributions, {
      "Study A": "#123456",
    });

    expect(prepared.map((group) => group.color)).toEqual([
      "#d97706",
      "#123456",
      "#d97706",
    ]);

    expect(prepared.map((group) => group.label)).toEqual([
      "Study B (PD Group)",
      "Study A (PD Group)",
      "Study B (HC Group)",
    ]);

    const reversed = prepareBiomarkerDistributions(distributions.toReversed(), {
      "Study A": "#123456",
    });

    expect(reversed.map((group) => group.color)).toEqual(
      prepared.map((group) => group.color).toReversed(),
    );
  });

  it("reuses palette colors when the number of cohorts exceeds the palette", () => {
    const distributions = Array.from({ length: 9 }, (_, index) =>
      sample({
        cohort: `Study ${index + 1}`,
        label: `Study ${index + 1} (PD Group)`,
      }),
    );

    const prepared = prepareBiomarkerDistributions(distributions);

    expect(prepared.map((group) => group.color)).toEqual([
      "#2563eb",
      "#d97706",
      "#059669",
      "#9333ea",
      "#dc2626",
      "#0f766e",
      "#4f46e5",
      "#be185d",
      "#2563eb",
    ]);
  });

  it("returns no prepared distributions for empty input", () => {
    expect(prepareBiomarkerDistributions([])).toEqual([]);
  });
});

describe("buildBiomarkerChartOptions", () => {
  it("constructs boxplot and outlier scatter series", () => {
    const groups = prepareBiomarkerDistributions(
      [
        sample(),
        sample({
          label: "Study B (PD Group)",
          cohort: "Study B",
          values: [-6, 0, 0, 0, 0, 0],
        }),
        sample({
          label: "Study C (PD Group)",
          cohort: "Study C",
          values: [10, 20, 30, 40],
        }),
      ],
      {
        "Study A": "#123456",
        "Study B": "#654321",
        "Study C": "#abcdef",
      },
    );

    const options = buildBiomarkerChartOptions(groups);

    expect(options.series).toMatchObject([
      {
        type: "boxplot",
        name: "Distributions",
        data: [
          {
            name: "Study A (PD Group)",
            value: [1, 2, 3.5, 5, 5],
            itemStyle: {
              color: "#123456",
              borderColor: "#123456",
            },
          },
          {
            name: "Study B (PD Group)",
            value: [0, 0, 0, 0, 0],
            itemStyle: {
              color: "#654321",
              borderColor: "#654321",
            },
          },
          {
            name: "Study C (PD Group)",
            value: [10, 15, 25, 35, 40],
            itemStyle: {
              color: "#abcdef",
              borderColor: "#abcdef",
            },
          },
        ],
      },
      {
        type: "scatter",
        name: "Outliers",
        data: [
          {
            name: "Study A (PD Group)",
            value: [0, 100],
            itemStyle: {
              color: "#123456",
            },
          },
          {
            name: "Study B (PD Group)",
            value: [1, -6],
            itemStyle: {
              color: "#654321",
            },
          },
        ],
      },
    ]);

    expect(options.xAxis).toMatchObject({
      type: "category",
      data: ["Study A (PD Group)", "Study B (PD Group)", "Study C (PD Group)"],
    });

    expect(options.yAxis).toMatchObject({
      type: "value",
      scale: true,
      name: "Measurement value",
    });
  });

  it("constructs an empty chart with default accessibility information", () => {
    const options = buildBiomarkerChartOptions([]);

    expect(options).toMatchObject({
      animation: false,
      backgroundColor: "#ffffff",
      aria: {
        enabled: true,
        label: {
          description:
            "Biomarker distributions. Boxplots showing medians, " +
            "quartiles, whiskers, and statistical outliers.",
        },
      },
      xAxis: {
        data: [],
      },
      series: [
        {
          type: "boxplot",
          data: [],
        },
        {
          type: "scatter",
          data: [],
        },
      ],
    });
  });

  it.each([
    {
      compact: false,
      left: 100,
      right: 32,
      bottom: 110,
      rotation: 25,
      limit: 22,
      truncated: "ABCDEFGHIJKLMNOPQRS...",
    },
    {
      compact: true,
      left: 80,
      right: 20,
      bottom: 90,
      rotation: 35,
      limit: 16,
      truncated: "ABCDEFGHIJKLM...",
    },
  ])(
    "configures responsive chart options with compact=$compact",
    ({ compact, left, right, bottom, rotation, limit, truncated }) => {
      const options = buildBiomarkerChartOptions(
        prepareBiomarkerDistributions([sample()]),
        compact,
        "Age distributions",
      );

      expect(options.grid).toMatchObject({
        left,
        right,
        top: 30,
        bottom,
      });

      expect(options.xAxis).toMatchObject({
        axisLabel: {
          rotate: rotation,
        },
      });

      expect(options.aria).toMatchObject({
        enabled: true,
        label: {
          description:
            "Age distributions. Boxplots showing medians, " +
            "quartiles, whiskers, and statistical outliers.",
        },
      });

      const formatter = getAxisLabelFormatter(options);

      expect(formatter("Age")).toBe("Age");

      expect(formatter("A".repeat(limit))).toBe("A".repeat(limit));

      expect(formatter("ABCDEFGHIJKLMNOPQRSTUVWXYZ")).toBe(truncated);
    },
  );
});

describe("biomarker tooltip formatter", () => {
  it("formats boxplot statistics and escapes the group label", () => {
    const options = buildBiomarkerChartOptions(createTooltipGroups());
    const formatter = getFormatter(options.tooltip);

    expect(formatter({ seriesIndex: 0, dataIndex: 0 })).toBe(
      [
        "<strong>&lt;Study A&gt; &amp; &quot;PD&quot;</strong>",
        "Participants: 6",
        "Median: 0",
        "Q1: 0",
        "Q3: 0",
        "Whiskers: 0 - 0",
        "Mean: 1",
        "SD: 2.4495",
        "Outliers: 1",
      ].join("<br>"),
    );
  });

  it("formats outlier measurements using the corresponding group index", () => {
    const options = buildBiomarkerChartOptions(createTooltipGroups());
    const formatter = getFormatter(options.tooltip);

    expect(
      formatter({
        seriesIndex: 1,
        dataIndex: 0,
        value: [0, 6],
      }),
    ).toBe(
      [
        "<strong>&lt;Study A&gt; &amp; &quot;PD&quot;</strong>",
        "Measurement: 6",
        "Outlier",
      ].join("<br>"),
    );
  });

  it("displays unavailable standard deviations for single observations", () => {
    const options = buildBiomarkerChartOptions(createTooltipGroups());
    const formatter = getFormatter(options.tooltip);

    expect(formatter({ seriesIndex: 0, dataIndex: 1 })).toBe(
      [
        "<strong>Study B (PD Group)</strong>",
        "Participants: 1",
        "Median: 42",
        "Q1: 42",
        "Q3: 42",
        "Whiskers: 42 - 42",
        "Mean: 42",
        "SD: N/R",
        "Outliers: 0",
      ].join("<br>"),
    );
  });

  it.each([
    null,
    undefined,
    "invalid",
    {},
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
  ])("returns an empty tooltip for invalid parameters: %j", (params) => {
    const options = buildBiomarkerChartOptions(createTooltipGroups());
    const formatter = getFormatter(options.tooltip);

    expect(formatter(params)).toBe("");
  });
});
