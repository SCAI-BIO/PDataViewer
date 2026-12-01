// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as EChartsCore from "echarts/core";
import { expect, it, vi } from "vitest";

import type { BiomarkerDistribution } from "../types";
import { BiomarkerBoxplot } from "./BiomarkerBoxplot";

type EChartsType = EChartsCore.EChartsType;
type ChartDouble = ReturnType<typeof createChart>;

const initChart = vi.hoisted(() => vi.fn<() => ChartDouble>());

vi.mock("echarts/core", async (importOriginal) => ({
  ...(await importOriginal<typeof EChartsCore>()),
  init: initChart,
}));

const HC = "Study A (HC Group)";
const PD = "Study A (PD Group)";
const STUDY_B_PD = "Study B (PD Group)";

const distributions = [
  {
    label: HC,
    cohort: "Study A",
    diagnosis: "HC",
    values: [50, 55, 60, NaN],
  },
  {
    label: PD,
    cohort: "Study A",
    diagnosis: "PD",
    values: [65, 70, 75],
  },
  {
    label: STUDY_B_PD,
    cohort: "Study B",
    diagnosis: "PD",
    values: [60, 65, 70],
  },
] satisfies BiomarkerDistribution[];

const invalidGroup: BiomarkerDistribution = {
  label: "Invalid group",
  cohort: "Study C",
  diagnosis: "PD",
  values: [NaN, Infinity],
};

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

function expectVisibleGroups(chart: ChartDouble, labels: string[]) {
  expect(chart.setOption).toHaveBeenLastCalledWith(
    expect.objectContaining({
      xAxis: expect.objectContaining({ data: labels }),
    }),
    { notMerge: true },
  );
}

it("renders desktop distributions, cohort legend and summary statistics", async () => {
  const { chart, user } = setup();

  render(
    <BiomarkerBoxplot
      title="Age"
      distributions={[...distributions, invalidGroup]}
    />,
  );

  expect(screen.getByRole("heading", { name: "Age" })).toBeInTheDocument();

  expect(
    screen.getByRole("region", { name: "Biomarker boxplot" }),
  ).toBeInTheDocument();

  expectVisibleGroups(chart, [HC, PD, STUDY_B_PD]);

  const legend = screen.getByRole("list", {
    name: "Cohort color legend",
  });

  expect(
    within(legend)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Study A", "Study B"]);

  expect(screen.getByRole("status")).toHaveTextContent(
    "1 group contained no valid numerical measurements",
  );

  expect(
    screen.queryByText("Choose groups to compare"),
  ).not.toBeInTheDocument();

  await user.click(screen.getByText("Summary statistics"));

  expect(screen.getByRole("heading", { name: HC })).toBeVisible();
  expect(screen.getByText("55", { exact: true })).toBeVisible();

  expect(
    screen.queryByRole("heading", { name: invalidGroup.label }),
  ).not.toBeInTheDocument();
});

it("exports the current chart as SVG", async () => {
  const { chart, user } = setup();
  const downloads: string[] = [];

  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });

  render(<BiomarkerBoxplot title="Age" distributions={distributions} />);

  await user.click(screen.getByRole("button", { name: "Export SVG" }));

  expect(chart.getDataURL).toHaveBeenCalledExactlyOnceWith({
    type: "svg",
    backgroundColor: "#ffffff",
  });

  expect(downloads).toEqual(["age.svg"]);
});

it("does not initialize a chart without valid measurements", () => {
  setup();

  const { rerender } = render(<BiomarkerBoxplot distributions={[]} />);

  expect(
    screen.getByText("No valid biomarker measurements available"),
  ).toBeInTheDocument();

  expect(screen.queryByRole("status")).not.toBeInTheDocument();

  rerender(
    <BiomarkerBoxplot
      distributions={[
        invalidGroup,
        { ...invalidGroup, label: "Empty group", values: [] },
      ]}
    />,
  );

  expect(screen.getByRole("status")).toHaveTextContent(
    "2 groups contained no valid numerical measurements",
  );

  expect(
    screen.queryByRole("button", { name: "Export SVG" }),
  ).not.toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Biomarker boxplot" }),
  ).not.toBeInTheDocument();

  expect(initChart).not.toHaveBeenCalled();
});

it("supports focused mobile comparison, showing all groups and resetting", async () => {
  const { chart, user } = setup(true);

  render(<BiomarkerBoxplot distributions={distributions} />);

  expect(screen.getByText("Comparing 2 of 3 groups")).toBeInTheDocument();
  expectVisibleGroups(chart, [HC, PD]);

  await user.click(screen.getByText("Choose groups to compare"));

  const hc = screen.getByRole("checkbox", { name: HC });
  const pd = screen.getByRole("checkbox", { name: PD });
  const studyB = screen.getByRole("checkbox", { name: STUDY_B_PD });

  expect(hc).toBeChecked();
  expect(pd).toBeChecked();
  expect(studyB).not.toBeChecked();

  await user.click(hc);

  expect(pd).toBeDisabled();
  expectVisibleGroups(chart, [PD]);

  expect(screen.getByText("Comparing 1 of 3 groups")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Show all" }));

  expectVisibleGroups(chart, [HC, PD, STUDY_B_PD]);

  expect(
    screen.queryByRole("button", { name: "Show all" }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Reset selection" }));

  expectVisibleGroups(chart, [HC, PD]);
  expect(studyB).not.toBeChecked();
});

it("reconciles mobile selections when distributions or the title change", async () => {
  const { chart, user } = setup(true);

  const { rerender } = render(
    <BiomarkerBoxplot title="Age" distributions={distributions} />,
  );

  await user.click(screen.getByText("Choose groups to compare"));
  await user.click(screen.getByRole("checkbox", { name: STUDY_B_PD }));
  await user.click(screen.getByRole("checkbox", { name: HC }));

  expectVisibleGroups(chart, [PD, STUDY_B_PD]);

  // Preserve selections that remain available.
  rerender(
    <BiomarkerBoxplot
      title="Age"
      distributions={[distributions[0], distributions[2]]}
    />,
  );

  expectVisibleGroups(chart, [STUDY_B_PD]);

  // Restore defaults when no selected groups remain.
  rerender(<BiomarkerBoxplot title="Age" distributions={[distributions[0]]} />);

  expectVisibleGroups(chart, [HC]);

  // A different biomarker starts with its default selection.
  rerender(
    <BiomarkerBoxplot title="Motor score" distributions={distributions} />,
  );

  expectVisibleGroups(chart, [HC, PD]);

  expect(
    screen.getByText(/Motor score\. Boxplot comparison of/),
  ).toHaveTextContent(`Motor score. Boxplot comparison of ${HC}, ${PD}.`);
});
