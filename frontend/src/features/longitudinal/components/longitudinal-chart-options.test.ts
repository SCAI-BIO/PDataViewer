import { describe, expect, it } from "vitest";

import type { RetentionSeries } from "../utils/retention";

import {
  buildLongitudinalChartOptions,
  getSeriesColor,
  type LongitudinalChartOption,
} from "./longitudinal-chart-options";

const sampleSeries: RetentionSeries[] = [
  {
    name: "Study A",
    points: [
      {
        months: 0,
        retentionPercent: 100,
        patientCount: 1500,
        totalPatientCount: 1500,
      },
      {
        months: 6,
        retentionPercent: 83.33333333333334,
        patientCount: 1250,
        totalPatientCount: 1500,
      },
      {
        months: 12,
        retentionPercent: null,
        patientCount: 1600,
        totalPatientCount: 1500,
      },
      {
        months: 18,
        retentionPercent: 0,
        patientCount: 0,
        totalPatientCount: 1500,
      },
    ],
  },
  {
    name: "Study B",
    points: [
      {
        months: 6,
        retentionPercent: 50,
        patientCount: 50,
        totalPatientCount: 100,
      },
      {
        months: 12,
        retentionPercent: 20,
        patientCount: 20,
        totalPatientCount: 100,
      },
    ],
  },
];

function getTooltipFormatter(options: LongitudinalChartOption) {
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

describe("getSeriesColor", () => {
  it("prioritizes explicitly configured cohort colors", () => {
    expect(
      getSeriesColor("Study A", 0, {
        "Study A": "#123456",
      }),
    ).toBe("#123456");
  });

  it.each([
    { index: 0, expected: "#2563eb" },
    { index: 1, expected: "#d97706" },
    { index: 7, expected: "#4f46e5" },
    { index: 8, expected: "#2563eb" },
    { index: 9, expected: "#d97706" },
  ])("returns the palette color for index $index", ({ index, expected }) => {
    expect(getSeriesColor("Unknown study", index, {})).toBe(expected);
  });

  it.each([-1, NaN, Infinity, 1.5])(
    "returns the defensive fallback for invalid index %s",
    (index) => {
      expect(getSeriesColor("Unknown study", index, {})).toBe("#610030");
    },
  );
});

describe("buildLongitudinalChartOptions", () => {
  it("constructs line series and preserves missing measurements", () => {
    const options = buildLongitudinalChartOptions(sampleSeries, {
      "Study A": "#123456",
    });

    expect(options.series).toMatchObject([
      {
        type: "line",
        name: "Study A",
        data: [
          [0, 100],
          [6, 83.33333333333334],
          [12, null],
          [18, 0],
        ],
        symbol: "circle",
        symbolSize: 7,
        showSymbol: true,
        smooth: false,
        connectNulls: false,
        lineStyle: {
          color: "#123456",
          width: 2.5,
          type: "solid",
        },
        itemStyle: {
          color: "#123456",
        },
        emphasis: {
          focus: "series",
        },
        markLine: {
          silent: true,
          symbol: "none",
          label: {
            show: true,
            formatter: "50% retention",
          },
          data: [{ yAxis: 50 }],
        },
      },
      {
        type: "line",
        name: "Study B",
        data: [
          [6, 50],
          [12, 20],
        ],
        symbol: "rect",
        smooth: false,
        connectNulls: false,
        lineStyle: {
          color: "#d97706",
          type: "dashed",
        },
        itemStyle: {
          color: "#d97706",
        },
        markLine: undefined,
      },
    ]);

    expect(options.yAxis).toMatchObject({
      type: "value",
      min: 0,
      max: 100,
      interval: 20,
    });

    expect(options.xAxis).toMatchObject({
      type: "value",
      min: 0,
    });
  });

  it("constructs an empty chart with default accessibility information", () => {
    const options = buildLongitudinalChartOptions([]);

    expect(options).toMatchObject({
      animation: false,
      backgroundColor: "#ffffff",
      aria: {
        enabled: true,
        label: {
          description:
            "Participant retention. Participant retention over months in study.",
        },
      },
      series: [],
    });
  });

  it("cycles symbols and line styles for multiple series", () => {
    const series: RetentionSeries[] = Array.from({ length: 6 }, (_, index) => ({
      name: `Study ${index + 1}`,
      points: [],
    }));

    const options = buildLongitudinalChartOptions(series);

    expect(options.series).toMatchObject([
      {
        symbol: "circle",
        lineStyle: { type: "solid" },
      },
      {
        symbol: "rect",
        lineStyle: { type: "dashed" },
      },
      {
        symbol: "diamond",
        lineStyle: { type: "dotted" },
      },
      {
        symbol: "triangle",
        lineStyle: { type: "solid" },
      },
      {
        symbol: "roundRect",
        lineStyle: { type: "dashed" },
      },
      {
        symbol: "circle",
        lineStyle: { type: "dotted" },
      },
    ]);
  });

  it.each([
    {
      compact: false,
      trigger: "axis",
      showLegend: true,
      left: 16,
      right: 20,
      top: 24,
      bottom: 90,
      xAxisName: "Months in Study",
      yAxisName: "Retention (%)",
      splitNumber: 6,
    },
    {
      compact: true,
      trigger: "item",
      showLegend: false,
      left: 8,
      right: 8,
      top: 12,
      bottom: 55,
      xAxisName: "Months",
      yAxisName: "",
      splitNumber: 4,
    },
  ])(
    "configures responsive chart options with compact=$compact",
    ({
      compact,
      trigger,
      showLegend,
      left,
      right,
      top,
      bottom,
      xAxisName,
      yAxisName,
      splitNumber,
    }) => {
      const options = buildLongitudinalChartOptions(
        sampleSeries,
        {},
        "Age availability",
        compact,
      );

      expect(options.tooltip).toMatchObject({
        trigger,
        confine: true,
        renderMode: "html",
      });

      expect(options.legend).toMatchObject({
        show: showLegend,
        type: "scroll",
      });

      expect(options.grid).toMatchObject({
        left,
        right,
        top,
        bottom,
        containLabel: true,
      });

      expect(options.xAxis).toMatchObject({
        name: xAxisName,
        splitNumber,
      });

      expect(options.yAxis).toMatchObject({
        name: yAxisName,
        axisLabel: {
          formatter: "{value}%",
        },
      });

      expect(options.series).toMatchObject([
        {
          markLine: {
            label: {
              show: !compact,
            },
            data: [{ yAxis: 50 }],
          },
        },
        {
          markLine: undefined,
        },
      ]);

      expect(options.aria).toMatchObject({
        enabled: true,
        label: {
          description:
            "Age availability. Participant retention over months in study.",
        },
      });
    },
  );
});

describe("longitudinal tooltip formatter", () => {
  it("formats participant counts and retention percentages", () => {
    const options = buildLongitudinalChartOptions(sampleSeries);
    const formatter = getTooltipFormatter(options);

    const tooltip = formatter({
      seriesIndex: 0,
      dataIndex: 1,
    });

    expect(tooltip).toContain("<strong>Study A</strong>");
    expect(tooltip).toContain("Month: 6");
    expect(tooltip).toContain("Retention: 83.3%");
    expect(tooltip).toMatch(/Participants: 1,250\s*\/ 1,500/);
  });

  it("escapes HTML characters in series names", () => {
    const series: RetentionSeries[] = [
      {
        ...sampleSeries[0],
        name: `<Study A> & "PD" 'Group'`,
      },
    ];

    const options = buildLongitudinalChartOptions(series);
    const formatter = getTooltipFormatter(options);

    const tooltip = formatter({
      seriesIndex: 0,
      dataIndex: 0,
    });

    expect(tooltip).toContain(
      "<strong>&lt;Study A&gt; &amp; &quot;PD&quot; &#39;Group&#39;</strong>",
    );

    expect(tooltip).not.toContain("<Study A>");
  });

  it("displays unavailable retention as N/R", () => {
    const options = buildLongitudinalChartOptions(sampleSeries);
    const formatter = getTooltipFormatter(options);

    const tooltip = formatter({
      seriesIndex: 0,
      dataIndex: 2,
    });

    expect(tooltip).toContain("Month: 12");
    expect(tooltip).toContain("Retention: N/R");
    expect(tooltip).toMatch(/Participants: 1,600\s*\/ 1,500/);
  });

  it("displays zero retention as a valid percentage", () => {
    const options = buildLongitudinalChartOptions(sampleSeries);
    const formatter = getTooltipFormatter(options);

    const tooltip = formatter({
      seriesIndex: 0,
      dataIndex: 3,
    });

    expect(tooltip).toContain("Retention: 0.0%");
    expect(tooltip).toMatch(/Participants: 0\s*\/ 1,500/);
  });

  it("formats multiple series and ignores invalid tooltip entries", () => {
    const options = buildLongitudinalChartOptions(sampleSeries);
    const formatter = getTooltipFormatter(options);

    const first = {
      seriesIndex: 0,
      dataIndex: 1,
    };

    const second = {
      seriesIndex: 1,
      dataIndex: 0,
    };

    const tooltip = formatter([
      first,
      null,
      { seriesIndex: 99, dataIndex: 0 },
      { seriesIndex: 0, dataIndex: 99 },
      second,
      "invalid",
    ]);

    expect(tooltip).toBe([formatter(first), formatter(second)].join(""));

    expect(tooltip).toContain("<strong>Study A</strong>");
    expect(tooltip).toContain("<strong>Study B</strong>");
    expect(tooltip).toContain("Retention: 83.3%");
    expect(tooltip).toContain("Retention: 50.0%");
  });

  it.each([
    { params: null },
    { params: undefined },
    { params: "invalid" },
    { params: {} },
    { params: { dataIndex: 0 } },
    { params: { seriesIndex: 0 } },
    { params: { seriesIndex: "0", dataIndex: 0 } },
    { params: { seriesIndex: 0, dataIndex: "0" } },
    { params: { seriesIndex: 99, dataIndex: 0 } },
    { params: { seriesIndex: 0, dataIndex: 99 } },
    { params: { seriesIndex: -1, dataIndex: 0 } },
    { params: { seriesIndex: 0, dataIndex: -1 } },
    { params: [] },
  ])(
    "returns an empty tooltip for invalid parameters: $params",
    ({ params }) => {
      const options = buildLongitudinalChartOptions(sampleSeries);
      const formatter = getTooltipFormatter(options);

      expect(formatter(params)).toBe("");
    },
  );

  it("returns an empty tooltip when no series exist", () => {
    const options = buildLongitudinalChartOptions([]);
    const formatter = getTooltipFormatter(options);

    expect(
      formatter({
        seriesIndex: 0,
        dataIndex: 0,
      }),
    ).toBe("");
  });
});
