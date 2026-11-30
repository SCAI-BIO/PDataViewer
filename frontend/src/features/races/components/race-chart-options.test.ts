import { describe, expect, it } from "vitest";

import { getFormatter } from "@/test/chart-utils";

import type { RaceDistributionData } from "../types";
import {
  buildRaceChartOptions,
  getRaceColor,
  getTotalSelections,
} from "./race-chart-options";

function row(name: string, value: number): RaceDistributionData {
  return {
    name,
    value,
    validCount: 1300,
    unknownCount: 100,
    missingCount: 100,
  };
}

const rows = [
  row("American Indian or Alaska Native", 0),
  row("White", 1250),
  row("Asian", 250),
];

describe("getRaceColor", () => {
  it.each([
    ["White", "#610030"],
    ["Asian", "#2563eb"],
    ["Black or African American", "#059669"],
    ["Native Hawaiian or Other Pacific Islander", "#d97706"],
    ["American Indian or Alaska Native", "#7c3aed"],
    ["Other", "#a21caf"],
    ["𐐀", "#9a3412"],
    ["", "#be123c"],
    ["constructor", "#be123c"],
    ["toString", "#9a3412"],
    ["__proto__", "#9a3412"],
  ])("returns the correct color for %s", (name, expected) => {
    expect(getRaceColor(name)).toBe(expected);
  });
});

describe("getTotalSelections", () => {
  it("sums selections rather than participant counts", () => {
    expect(getTotalSelections(rows)).toBe(1500);
    expect(getTotalSelections([])).toBe(0);
  });
});

describe("buildRaceChartOptions", () => {
  it("constructs a chart using positive selection counts", () => {
    const options = buildRaceChartOptions(rows);

    expect(options.series).toMatchObject([
      {
        type: "pie",
        stillShowZeroSum: false,
        data: [
          { name: "White", value: 1250, itemStyle: { color: "#610030" } },
          { name: "Asian", value: 250, itemStyle: { color: "#2563eb" } },
        ],
      },
    ]);

    expect(options.aria).toMatchObject({
      enabled: true,
      label: {
        description:
          "Pie chart with 1,500 recorded race selections. " +
          "Participants may select multiple categories.",
      },
    });
  });

  it.each([{ data: [] }, { data: [row("White", 0)] }])(
    "handles datasets without selections",
    ({ data }) => {
      const options = buildRaceChartOptions(data);

      expect(options.series).toMatchObject([{ data: [] }]);
      expect(getFormatter(options.tooltip)({ dataIndex: 0 })).toBe("");
    },
  );
});

describe("race tooltip", () => {
  const format = getFormatter(buildRaceChartOptions(rows).tooltip);

  it.each([
    { dataIndex: 0, name: "White", count: "1,250", percent: "83.3" },
    { dataIndex: 1, name: "Asian", count: "250", percent: "16.7" },
  ])("formats selections for $name", ({ dataIndex, name, count, percent }) => {
    expect(format({ dataIndex })).toBe(
      `<strong>${name}</strong>` +
        `<div>${count} selections</div>` +
        `<div>${percent}% of recorded selections</div>`,
    );
  });

  it("escapes category names and formats small percentages", () => {
    const options = buildRaceChartOptions([
      row("White", 999),
      row('<Other> & "Group"', 1),
    ]);

    expect(getFormatter(options.tooltip)({ dataIndex: 1 })).toBe(
      "<strong>&lt;Other&gt; &amp; &quot;Group&quot;</strong>" +
        "<div>1 selections</div>" +
        "<div>0.1% of recorded selections</div>",
    );
  });

  it.each([null, "invalid", {}, { dataIndex: "0" }, { dataIndex: 99 }])(
    "rejects invalid tooltip parameters: %j",
    (params) => {
      expect(format(params)).toBe("");
    },
  );
});
