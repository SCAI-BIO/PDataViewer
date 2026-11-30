import { describe, expect, it } from "vitest";

import type { RaceDistributionData } from "../types";

import {
  buildRaceChartOptions,
  getRaceColor,
  getTotalSelections,
  type RaceChartOption,
} from "./race-chart-options";

function sample(
  overrides: Partial<RaceDistributionData> = {},
): RaceDistributionData {
  return {
    name: "White",
    value: 1250,
    validCount: 1300,
    unknownCount: 100,
    missingCount: 100,
    ...overrides,
  };
}

const sampleRows = [
  sample({
    name: "American Indian or Alaska Native",
    value: 0,
  }),
  sample(),
  sample({
    name: "Asian",
    value: 250,
  }),
];

function getTooltipFormatter(options: RaceChartOption) {
  const tooltip = options.tooltip;

  if (
    typeof tooltip !== "object" ||
    tooltip === null ||
    !("formatter" in tooltip) ||
    typeof tooltip.formatter !== "function"
  ) {
    throw new Error("Expected a callable tooltip formatter");
  }

  const formatter = tooltip.formatter;

  return (params: unknown): unknown =>
    Reflect.apply(formatter, undefined, [params]);
}

describe("getRaceColor", () => {
  it.each([
    { name: "White", expected: "#610030" },
    { name: "Asian", expected: "#2563eb" },
    {
      name: "Black or African American",
      expected: "#059669",
    },
    {
      name: "Native Hawaiian or Other Pacific Islander",
      expected: "#d97706",
    },
    {
      name: "American Indian or Alaska Native",
      expected: "#7c3aed",
    },
  ])("returns the configured color for $name", ({ name, expected }) => {
    expect(getRaceColor(name)).toBe(expected);
  });

  it.each([
    { name: "Other", expected: "#a21caf" },
    { name: "Unknown category", expected: "#a21caf" },
    { name: "𐐀", expected: "#9a3412" },
    { name: "", expected: "#be123c" },
  ])(
    "returns a deterministic fallback color for $name",
    ({ name, expected }) => {
      expect(getRaceColor(name)).toBe(expected);
      expect(getRaceColor(name)).toBe(expected);
    },
  );

  it.each(["constructor", "toString", "__proto__"])(
    "does not use inherited object properties: %s",
    (name) => {
      expect(getRaceColor(name)).toMatch(/^#[0-9a-f]{6}$/);
    },
  );
});

describe("getTotalSelections", () => {
  it("sums recorded selections rather than participant counts", () => {
    expect(getTotalSelections(sampleRows)).toBe(1500);
  });

  it("returns zero for empty input", () => {
    expect(getTotalSelections([])).toBe(0);
  });

  it("returns zero when all selection counts are zero", () => {
    expect(
      getTotalSelections([
        sample({ value: 0 }),
        sample({ name: "Asian", value: 0 }),
      ]),
    ).toBe(0);
  });
});

describe("buildRaceChartOptions", () => {
  it("constructs a pie chart using positive selection counts", () => {
    const options = buildRaceChartOptions(sampleRows);

    expect(options).toMatchObject({
      animation: false,
      backgroundColor: "#ffffff",
      aria: {
        enabled: true,
        label: {
          description:
            "Pie chart with 1,500 recorded race selections. " +
            "Participants may select multiple categories.",
        },
      },
      tooltip: {
        trigger: "item",
        confine: true,
        renderMode: "html",
      },
      series: [
        {
          name: "Race selections",
          type: "pie",
          radius: ["50%", "73%"],
          center: ["50%", "50%"],
          stillShowZeroSum: false,
          label: {
            show: false,
          },
          labelLine: {
            show: false,
          },
          data: [
            {
              name: "White",
              value: 1250,
              itemStyle: {
                color: "#610030",
              },
            },
            {
              name: "Asian",
              value: 250,
              itemStyle: {
                color: "#2563eb",
              },
            },
          ],
        },
      ],
    });

    expect(sampleRows).toHaveLength(3);
    expect(sampleRows[0].value).toBe(0);
  });

  it.each([
    {
      label: "empty input",
      rows: [],
    },
    {
      label: "zero selections",
      rows: [sample({ value: 0 }), sample({ name: "Asian", value: 0 })],
    },
  ])("constructs an empty chart for $label", ({ rows }) => {
    const options = buildRaceChartOptions(rows);

    expect(options).toMatchObject({
      aria: {
        enabled: true,
        label: {
          description:
            "Pie chart with 0 recorded race selections. " +
            "Participants may select multiple categories.",
        },
      },
      series: [
        {
          type: "pie",
          stillShowZeroSum: false,
          data: [],
        },
      ],
    });
  });
});

describe("race tooltip formatter", () => {
  it("formats counts and percentages using filtered chart indices", () => {
    const options = buildRaceChartOptions(sampleRows);
    const formatter = getTooltipFormatter(options);

    expect(formatter({ dataIndex: 0 })).toBe(
      "<strong>White</strong>" +
        "<div>1,250 selections</div>" +
        "<div>83.3% of recorded selections</div>",
    );

    expect(formatter({ dataIndex: 1 })).toBe(
      "<strong>Asian</strong>" +
        "<div>250 selections</div>" +
        "<div>16.7% of recorded selections</div>",
    );
  });

  it("escapes HTML characters in category names", () => {
    const options = buildRaceChartOptions([
      sample({
        name: `<Category> & "Other" 'Group'`,
        value: 100,
      }),
    ]);

    const formatter = getTooltipFormatter(options);

    expect(formatter({ dataIndex: 0 })).toBe(
      "<strong>&lt;Category&gt; &amp; &quot;Other&quot; &#39;Group&#39;</strong>" +
        "<div>100 selections</div>" +
        "<div>100.0% of recorded selections</div>",
    );
  });

  it("formats small selection percentages", () => {
    const options = buildRaceChartOptions([
      sample({ value: 999 }),
      sample({
        name: "Asian",
        value: 1,
      }),
    ]);

    const formatter = getTooltipFormatter(options);

    expect(formatter({ dataIndex: 1 })).toContain(
      "0.1% of recorded selections",
    );
  });

  it.each([
    { params: null },
    { params: undefined },
    { params: "invalid" },
    { params: {} },
    { params: { dataIndex: "0" } },
    { params: { dataIndex: -1 } },
    { params: { dataIndex: 99 } },
    { params: { dataIndex: NaN } },
    { params: { dataIndex: 0.5 } },
  ])(
    "returns an empty tooltip for invalid parameters: $params",
    ({ params }) => {
      const options = buildRaceChartOptions(sampleRows);
      const formatter = getTooltipFormatter(options);

      expect(formatter(params)).toBe("");
    },
  );

  it("returns an empty tooltip when no selections exist", () => {
    const options = buildRaceChartOptions([sample({ value: 0 })]);

    const formatter = getTooltipFormatter(options);

    expect(formatter({ dataIndex: 0 })).toBe("");
  });
});
