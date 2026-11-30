import { describe, expect, it } from "vitest";

import { getFormatter } from "@/test/chart-utils";

import type { RetentionPoint, RetentionSeries } from "../utils/retention";
import {
  buildLongitudinalChartOptions,
  getSeriesColor,
} from "./longitudinal-chart-options";

function point(
  months: number,
  retentionPercent: number | null,
  patientCount: number,
  totalPatientCount = 1500,
): RetentionPoint {
  return { months, retentionPercent, patientCount, totalPatientCount };
}

const series: RetentionSeries[] = [
  {
    name: "<Study A>",
    points: [
      point(0, 100, 1500),
      point(6, 83.33333333333334, 1250),
      point(12, null, 1600),
      point(18, 0, 0),
    ],
  },
  {
    name: "Study B",
    points: [point(6, 50, 50, 100), point(12, 20, 20, 100)],
  },
];

describe("getSeriesColor", () => {
  it("prioritizes configured colors", () => {
    expect(getSeriesColor("Study A", 0, { "Study A": "#123456" })).toBe(
      "#123456",
    );
  });

  it.each([
    { index: 0, color: "#2563eb" },
    { index: 7, color: "#4f46e5" },
    { index: 8, color: "#2563eb" },
    { index: -1, color: "#610030" },
    { index: NaN, color: "#610030" },
  ])("returns $color for index $index", ({ index, color }) => {
    expect(getSeriesColor("Unknown", index, {})).toBe(color);
  });
});

describe("buildLongitudinalChartOptions", () => {
  it("preserves measurements without smoothing or connecting missing values", () => {
    const options = buildLongitudinalChartOptions(series, {
      "<Study A>": "#123456",
    });

    expect(options.series).toMatchObject([
      {
        type: "line",
        name: "<Study A>",
        data: [
          [0, 100],
          [6, 83.33333333333334],
          [12, null],
          [18, 0],
        ],
        smooth: false,
        connectNulls: false,
        lineStyle: { color: "#123456" },
        markLine: { data: [{ yAxis: 50 }] },
      },
      {
        type: "line",
        name: "Study B",
        data: [
          [6, 50],
          [12, 20],
        ],
        smooth: false,
        connectNulls: false,
        markLine: undefined,
      },
    ]);

    expect(options.yAxis).toMatchObject({ min: 0, max: 100 });
  });

  it("handles empty datasets", () => {
    expect(buildLongitudinalChartOptions([]).series).toEqual([]);
  });

  it("cycles symbols and line styles", () => {
    const options = buildLongitudinalChartOptions(
      Array.from({ length: 6 }, (_, index) => ({
        name: `Study ${index}`,
        points: [],
      })),
    );

    expect(options.series).toMatchObject([
      { symbol: "circle", lineStyle: { type: "solid" } },
      { symbol: "rect", lineStyle: { type: "dashed" } },
      { symbol: "diamond", lineStyle: { type: "dotted" } },
      { symbol: "triangle", lineStyle: { type: "solid" } },
      { symbol: "roundRect", lineStyle: { type: "dashed" } },
      { symbol: "circle", lineStyle: { type: "dotted" } },
    ]);
  });

  it.each([false, true])("supports compact=%s", (compact) => {
    const options = buildLongitudinalChartOptions(series, {}, "Age", compact);

    expect(options.tooltip).toMatchObject({
      trigger: compact ? "item" : "axis",
    });

    expect(options.legend).toMatchObject({ show: !compact });

    expect(options.series).toMatchObject([
      { markLine: { label: { show: !compact } } },
      { markLine: undefined },
    ]);

    expect(options.aria).toMatchObject({
      enabled: true,
      label: {
        description: expect.stringContaining("Age"),
      },
    });
  });
});

describe("longitudinal tooltip", () => {
  const format = getFormatter(buildLongitudinalChartOptions(series).tooltip);

  it.each([
    { dataIndex: 1, expected: "83.3%" },
    { dataIndex: 2, expected: "N/R" },
    { dataIndex: 3, expected: "0.0%" },
  ])("formats retention as $expected", ({ dataIndex, expected }) => {
    expect(format({ seriesIndex: 0, dataIndex })).toContain(
      `Retention: ${expected}`,
    );
  });

  it("formats participant counts and escapes cohort names", () => {
    const tooltip = format({ seriesIndex: 0, dataIndex: 1 });

    expect(tooltip).toContain("<strong>&lt;Study A&gt;</strong>");
    expect(tooltip).toContain("Month: 6");
    expect(tooltip).toMatch(/Participants: 1,250\s*\/ 1,500/);
  });

  it("formats multiple series and ignores invalid entries", () => {
    const first = { seriesIndex: 0, dataIndex: 1 };
    const second = { seriesIndex: 1, dataIndex: 0 };

    expect(format([first, null, second])).toBe(
      [format(first), format(second)].join(""),
    );
  });

  it.each([
    null,
    "invalid",
    { dataIndex: 0 },
    { seriesIndex: 0 },
    { seriesIndex: "0", dataIndex: 0 },
    { seriesIndex: 0, dataIndex: "0" },
    { seriesIndex: 99, dataIndex: 0 },
    { seriesIndex: 0, dataIndex: 99 },
  ])("rejects invalid tooltip parameters: %j", (params) => {
    expect(format(params)).toBe("");
  });
});
