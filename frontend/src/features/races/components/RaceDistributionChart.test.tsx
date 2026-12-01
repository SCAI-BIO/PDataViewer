// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type * as EChartsCore from "echarts/core";
import { expect, it, vi } from "vitest";

import { mockRaceDistribution } from "@/test/mocks/handlers";

import { RaceDistributionChart } from "./RaceDistributionChart";

type EChartsType = EChartsCore.EChartsType;
type ChartDouble = ReturnType<typeof createChart>;

const initChart = vi.hoisted(() => vi.fn<() => ChartDouble>());

vi.mock("echarts/core", async (importOriginal) => ({
  ...(await importOriginal<typeof EChartsCore>()),
  init: initChart,
}));

const data = [
  {
    ...mockRaceDistribution[0],
    value: 1250,
  },
  {
    ...mockRaceDistribution[1],
    value: 250,
  },
  {
    ...mockRaceDistribution[0],
    name: "Black or African American",
    value: 1,
  },
  {
    ...mockRaceDistribution[0],
    name: "American Indian or Alaska Native",
    value: 0,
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

function setup() {
  const chart = createChart();

  initChart.mockReset().mockReturnValue(chart);

  class MockResizeObserver implements ResizeObserver {
    observe = vi.fn<ResizeObserver["observe"]>();
    unobserve = vi.fn<ResizeObserver["unobserve"]>();
    disconnect = vi.fn<ResizeObserver["disconnect"]>();
  }

  vi.stubGlobal("ResizeObserver", MockResizeObserver);

  return { chart, user: userEvent.setup() };
}

it("renders selection totals, percentages and positive race categories", () => {
  const { chart } = setup();

  render(<RaceDistributionChart data={data} cohortCount={2} />);

  expect(
    screen.getByRole("heading", {
      name: "Recorded race selections",
    }),
  ).toBeInTheDocument();

  expect(screen.getByText("1,501")).toBeInTheDocument();

  expect(screen.getByText("Across 2 selected cohorts")).toBeInTheDocument();

  const breakdown = screen.getByRole("list", {
    name: "Race selection breakdown",
  });

  const items = within(breakdown).getAllByRole("listitem");

  expect(items).toHaveLength(3);

  const [white, asian, black] = items;

  expect(white).toHaveTextContent("White");
  expect(white).toHaveTextContent("83.3%");
  expect(white).toHaveTextContent("1,250");

  expect(asian).toHaveTextContent("Asian");
  expect(asian).toHaveTextContent("16.7%");
  expect(asian).toHaveTextContent("250");

  expect(black).toHaveTextContent("Black or African American");
  expect(black).toHaveTextContent("0.07%");

  expect(
    within(breakdown).queryByText("American Indian or Alaska Native"),
  ).not.toBeInTheDocument();

  expect(chart.setOption).toHaveBeenLastCalledWith(
    expect.objectContaining({
      series: [
        expect.objectContaining({
          type: "pie",
          data: [
            expect.objectContaining({ name: "White", value: 1250 }),
            expect.objectContaining({ name: "Asian", value: 250 }),
            expect.objectContaining({
              name: "Black or African American",
              value: 1,
            }),
          ],
        }),
      ],
    }),
    { notMerge: true },
  );

  expect(
    screen.getByText(/Each slice is a share of selected race responses/),
  ).toBeInTheDocument();

  expect(screen.getByRole("figure")).toBeInTheDocument();
});

it("updates the breakdown and cohort count when data changes", () => {
  const { chart } = setup();

  const { rerender } = render(
    <RaceDistributionChart data={mockRaceDistribution} cohortCount={2} />,
  );

  expect(screen.getByText("125")).toBeInTheDocument();

  const updatedData = [
    {
      ...mockRaceDistribution[0],
      value: 60,
    },
    {
      ...mockRaceDistribution[1],
      value: 20,
    },
  ];

  rerender(<RaceDistributionChart data={updatedData} cohortCount={1} />);

  expect(screen.getByText("Across 1 selected cohort")).toBeInTheDocument();

  expect(screen.getByText("80")).toBeInTheDocument();
  expect(screen.queryByText("125")).not.toBeInTheDocument();

  const breakdown = screen.getByRole("list", {
    name: "Race selection breakdown",
  });

  expect(within(breakdown).getByText("75.0%")).toBeInTheDocument();
  expect(within(breakdown).getByText("25.0%")).toBeInTheDocument();

  expect(chart.setOption).toHaveBeenLastCalledWith(
    expect.objectContaining({
      series: [
        expect.objectContaining({
          data: [
            expect.objectContaining({ name: "White", value: 60 }),
            expect.objectContaining({ name: "Asian", value: 20 }),
          ],
        }),
      ],
    }),
    { notMerge: true },
  );
});

it("exports the race distribution chart as SVG", async () => {
  const { chart, user } = setup();
  const downloads: string[] = [];

  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push(this.download);
  });

  render(<RaceDistributionChart data={mockRaceDistribution} cohortCount={2} />);

  await user.click(screen.getByRole("button", { name: "Export SVG" }));

  expect(chart.getDataURL).toHaveBeenCalledExactlyOnceWith({
    type: "svg",
    backgroundColor: "#ffffff",
  });

  expect(downloads).toEqual(["race-distribution.svg"]);
});

it.each([
  {
    label: "empty data",
    rows: [],
  },
  {
    label: "zero selections",
    rows: [{ ...mockRaceDistribution[0], value: 0 }],
  },
])("does not initialize a chart for $label", ({ rows }) => {
  setup();

  render(<RaceDistributionChart data={rows} cohortCount={1} />);

  expect(screen.getByText("0")).toBeInTheDocument();

  const breakdown = screen.getByRole("list", {
    name: "Race selection breakdown",
  });

  expect(within(breakdown).queryByRole("listitem")).not.toBeInTheDocument();

  expect(initChart).not.toHaveBeenCalled();
});
