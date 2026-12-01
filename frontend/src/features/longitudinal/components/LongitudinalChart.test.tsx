// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as EChartsCore from "echarts/core";
import { expect, it, vi } from "vitest";

import { mockLongitudinalData } from "@/test/mocks/handlers";

import {
  groupRetentionByCohort,
  type RetentionSeries,
} from "../utils/retention";
import { LongitudinalChart } from "./LongitudinalChart";

type EChartsType = EChartsCore.EChartsType;
type ChartDouble = ReturnType<typeof createChart>;

const initChart = vi.hoisted(() => vi.fn<() => ChartDouble>());

vi.mock("echarts/core", async (importOriginal) => ({
  ...(await importOriginal<typeof EChartsCore>()),
  init: initChart,
}));

const series: RetentionSeries[] = [
  ...groupRetentionByCohort(mockLongitudinalData),
  {
    name: "Study C",
    points: [
      {
        months: 0,
        retentionPercent: 75,
        patientCount: 75,
        totalPatientCount: 100,
      },
    ],
  },
];

function createChart() {
  return {
    setOption: vi.fn<EChartsType["setOption"]>(),
    resize: vi.fn<EChartsType["resize"]>(),
    dispose: vi.fn<EChartsType["dispose"]>(),
    isDisposed: vi.fn<EChartsType["isDisposed"]>(() => false),
    getDataURL: vi.fn<EChartsType["getDataURL"]>(
      () => "data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E",
    ),
  };
}

function setup(isMobile = false) {
  const chart = createChart();

  initChart.mockReset().mockReturnValue(chart);

  const media = Object.assign(new EventTarget(), {
    matches: isMobile,
  });

  vi.stubGlobal("matchMedia", () => media);

  class MockResizeObserver implements ResizeObserver {
    observe = vi.fn<ResizeObserver["observe"]>();
    unobserve = vi.fn<ResizeObserver["unobserve"]>();
    disconnect = vi.fn<ResizeObserver["disconnect"]>();
  }

  vi.stubGlobal("ResizeObserver", MockResizeObserver);

  return { chart, user: userEvent.setup() };
}

function expectVisibleSeries(chart: ChartDouble, names: string[]) {
  expect(chart.setOption).toHaveBeenLastCalledWith(
    expect.objectContaining({
      series: names.map((name) => expect.objectContaining({ name })),
    }),
    { notMerge: true },
  );
}

it("renders all desktop series and accessible chart information", () => {
  const { chart } = setup();

  render(
    <LongitudinalChart
      title="Measurement availability: Age"
      series={series}
      colors={{ "Study A": "#123456" }}
    />,
  );

  expect(
    screen.getByRole("heading", {
      name: "Measurement availability: Age",
    }),
  ).toBeInTheDocument();

  expect(screen.getByRole("figure")).toBeInTheDocument();

  expectVisibleSeries(chart, ["Study A", "Study B", "Study C"]);

  expect(chart.setOption).toHaveBeenLastCalledWith(
    expect.objectContaining({
      series: expect.arrayContaining([
        expect.objectContaining({
          name: "Study A",
          lineStyle: expect.objectContaining({
            color: "#123456",
          }),
        }),
      ]),
    }),
    { notMerge: true },
  );

  expect(
    screen.getByText(/Retention percentage over time for/),
  ).toHaveTextContent("Study A, Study B, Study C");

  expect(
    screen.getByText(/Missing measurements do not necessarily indicate/),
  ).toBeInTheDocument();

  expect(
    screen.queryByText("Choose cohorts to compare"),
  ).not.toBeInTheDocument();
});

it("exports the current longitudinal chart as SVG", async () => {
  const { chart, user } = setup();
  const downloads: string[] = [];

  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });

  render(<LongitudinalChart title="Participant retention" series={series} />);

  await user.click(screen.getByRole("button", { name: "Export SVG" }));

  expect(chart.getDataURL).toHaveBeenCalledExactlyOnceWith({
    type: "svg",
    backgroundColor: "#ffffff",
  });

  expect(downloads).toEqual(["participant-retention.svg"]);
});

it.each([
  { series: [], label: "empty dataset" },
  {
    series: [{ name: "Study A", points: [] }],
    label: "empty series",
  },
])("does not initialize a chart for an $label", ({ series: emptySeries }) => {
  setup();

  render(<LongitudinalChart series={emptySeries} />);

  expect(
    screen.getByText("No longitudinal measurements available"),
  ).toBeInTheDocument();

  expect(screen.queryByRole("figure")).not.toBeInTheDocument();

  expect(
    screen.queryByRole("button", { name: "Export SVG" }),
  ).not.toBeInTheDocument();

  expect(initChart).not.toHaveBeenCalled();
});

it("supports focused mobile comparison and preserves series colors", async () => {
  const { chart, user } = setup(true);

  render(<LongitudinalChart series={series} />);

  expect(screen.getByText("Comparing 2 of 3 cohorts")).toBeInTheDocument();
  expectVisibleSeries(chart, ["Study A", "Study B"]);

  await user.click(screen.getByText("Choose cohorts to compare"));

  const studyA = screen.getByRole("checkbox", { name: "Study A" });
  const studyB = screen.getByRole("checkbox", { name: "Study B" });
  const studyC = screen.getByRole("checkbox", { name: "Study C" });

  expect(studyA).toBeChecked();
  expect(studyB).toBeChecked();
  expect(studyC).not.toBeChecked();

  await user.click(studyA);

  expect(studyB).toBeDisabled();
  expectVisibleSeries(chart, ["Study B"]);

  // Filtering must not change the remaining series color.
  expect(chart.setOption).toHaveBeenLastCalledWith(
    expect.objectContaining({
      series: [
        expect.objectContaining({
          name: "Study B",
          lineStyle: expect.objectContaining({
            color: "#d97706",
          }),
        }),
      ],
    }),
    { notMerge: true },
  );

  const legend = screen.getByRole("list", {
    name: "Visible cohort series",
  });

  expect(
    within(legend)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Study B"]);

  await user.click(screen.getByRole("button", { name: "Show all" }));

  expectVisibleSeries(chart, ["Study A", "Study B", "Study C"]);

  expect(
    screen.queryByRole("button", { name: "Show all" }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Reset selection" }));

  expectVisibleSeries(chart, ["Study A", "Study B"]);
  expect(studyC).not.toBeChecked();
});

it("reconciles mobile variable selections when available series change", async () => {
  const { chart, user } = setup(true);

  const age = { ...series[0], name: "Age" };
  const motorScore = { ...series[1], name: "Motor score" };
  const studyVisit = { ...series[2], name: "Study Visit" };

  const { rerender } = render(
    <LongitudinalChart
      series={[age, motorScore, studyVisit]}
      seriesType="variable"
    />,
  );

  expect(screen.getByText("Comparing 2 of 3 variables")).toBeInTheDocument();

  await user.click(screen.getByText("Choose variables to compare"));

  await user.click(screen.getByRole("checkbox", { name: "Study Visit" }));

  await user.click(screen.getByRole("checkbox", { name: "Age" }));

  expectVisibleSeries(chart, ["Motor score", "Study Visit"]);

  // Preserve selections that remain available.
  rerender(
    <LongitudinalChart series={[age, studyVisit]} seriesType="variable" />,
  );

  expectVisibleSeries(chart, ["Study Visit"]);

  // Restore defaults when all previous selections disappear.
  const diseaseDuration = {
    ...motorScore,
    name: "Disease duration",
  };

  rerender(
    <LongitudinalChart series={[age, diseaseDuration]} seriesType="variable" />,
  );

  expectVisibleSeries(chart, ["Age", "Disease duration"]);

  expect(screen.getByRole("checkbox", { name: "Age" })).toBeChecked();

  // Regression: toggling must operate on the effective selection.
  await user.click(screen.getByRole("checkbox", { name: "Age" }));

  expectVisibleSeries(chart, ["Disease duration"]);

  expect(screen.getByRole("checkbox", { name: "Age" })).not.toBeChecked();

  expect(
    screen.getByRole("checkbox", { name: "Disease duration" }),
  ).toBeDisabled();
});
