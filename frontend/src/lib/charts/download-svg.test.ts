// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

import { downloadChartSvg } from "./download-svg";

const SVG_DATA_URL = "data:image/svg+xml;charset=UTF-8,%3Csvg%3E%3C%2Fsvg%3E";

type ExportChart = NonNullable<Parameters<typeof downloadChartSvg>[0]>;

function createMockChart(disposed = false) {
  return {
    isDisposed: vi.fn<ExportChart["isDisposed"]>(() => disposed),
    getDataURL: vi.fn<ExportChart["getDataURL"]>(() => SVG_DATA_URL),
  };
}

function captureDownloads() {
  const downloads: {
    anchor: HTMLAnchorElement;
    attached: boolean;
  }[] = [];

  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({
        anchor: this,
        attached: document.body.contains(this),
      });
    });

  return { click, downloads };
}

describe("downloadChartSvg", () => {
  it("exports the chart as an SVG with a white background", () => {
    const chart = createMockChart();
    const { click, downloads } = captureDownloads();

    downloadChartSvg(chart, "Biomarker distributions");

    expect(chart.isDisposed).toHaveBeenCalledTimes(1);

    expect(chart.getDataURL).toHaveBeenCalledExactlyOnceWith({
      type: "svg",
      backgroundColor: "#ffffff",
    });

    expect(click).toHaveBeenCalledTimes(1);
    expect(downloads).toHaveLength(1);

    const { anchor, attached } = downloads[0];

    expect(anchor).toHaveAttribute("href", SVG_DATA_URL);

    expect(anchor).toHaveAttribute("download", "biomarker-distributions.svg");

    expect(attached).toBe(true);
    expect(anchor).not.toBeInTheDocument();
  });

  it.each([
    {
      title: "Participant Retention",
      filename: "participant-retention.svg",
    },
    {
      title: "  UPDRS III / Total Score  ",
      filename: "updrs-iii-total-score.svg",
    },
    {
      title: "Age___at---baseline",
      filename: "age-at-baseline.svg",
    },
    {
      title: "Ａｇｅ １２",
      filename: "age-12.svg",
    },
    {
      title: "MÜNCHEN 研究 42",
      filename: "münchen-研究-42.svg",
    },
    {
      title: "../../Study A\\Age",
      filename: "study-a-age.svg",
    },
    {
      title: "",
      filename: "chart.svg",
    },
    {
      title: "   ",
      filename: "chart.svg",
    },
    {
      title: "!@#$%^&*()",
      filename: "chart.svg",
    },
    {
      title: "a".repeat(150),
      filename: `${"a".repeat(100)}.svg`,
    },
    {
      title: `${"a".repeat(99)} - b`,
      filename: `${"a".repeat(99)}.svg`,
    },
  ])("normalizes the filename: $title", ({ title, filename }) => {
    const chart = createMockChart();
    const { click, downloads } = captureDownloads();

    downloadChartSvg(chart, title);

    expect(click).toHaveBeenCalledTimes(1);
    expect(downloads).toHaveLength(1);

    const { anchor } = downloads[0];

    expect(anchor).toHaveAttribute("download", filename);
    expect(anchor).not.toBeInTheDocument();
  });

  it("does not initiate a download when the chart is null", () => {
    const { click, downloads } = captureDownloads();

    downloadChartSvg(null, "Missing chart");

    expect(click).not.toHaveBeenCalled();
    expect(downloads).toEqual([]);
  });

  it("does not export a disposed chart", () => {
    const chart = createMockChart(true);
    const { click, downloads } = captureDownloads();

    downloadChartSvg(chart, "Disposed chart");

    expect(chart.isDisposed).toHaveBeenCalledTimes(1);
    expect(chart.getDataURL).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    expect(downloads).toEqual([]);
  });

  it("propagates chart export errors without initiating a download", () => {
    const chart = createMockChart();
    const { click } = captureDownloads();

    chart.getDataURL.mockImplementation(() => {
      throw new Error("SVG export failed");
    });

    expect(() => downloadChartSvg(chart, "Age")).toThrow("SVG export failed");

    expect(click).not.toHaveBeenCalled();
  });
});
