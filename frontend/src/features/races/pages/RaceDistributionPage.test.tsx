// @vitest-environment jsdom

import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import {
  mockCohorts,
  mockRaceDistribution,
  TEST_API_URL,
} from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import type { RaceDistributionChart } from "../components/RaceDistributionChart";
import { raceQueries } from "../queries";
import { RaceDistributionPage } from "./RaceDistributionPage";

function MockRaceDistributionChart({
  data,
  cohortCount,
}: ComponentProps<typeof RaceDistributionChart>) {
  return (
    <section aria-label="Race distribution chart">
      <p>Selected cohorts: {cohortCount}</p>

      <ul>
        {data.map((row) => (
          <li key={row.name}>
            {row.name}: {row.value}
          </li>
        ))}
      </ul>
    </section>
  );
}

vi.mock("../components/RaceDistributionChart", () => ({
  RaceDistributionChart: MockRaceDistributionChart,
}));

const COHORTS_URL = `${TEST_API_URL}/races/cohorts`;
const DISTRIBUTION_URL = `${TEST_API_URL}/races/distribution`;

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function setup() {
  return renderWithProviders(<RaceDistributionPage />, {
    route: "/races",
  });
}

function findChart() {
  return screen.findByRole("region", {
    name: "Race distribution chart",
  });
}

function failRequest(url: string) {
  server.use(
    http.get(url, () =>
      HttpResponse.json({ detail: "Service unavailable" }, { status: 503 }),
    ),
  );
}

it("loads all cohorts by default and supports filtering and clearing", async () => {
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.get(DISTRIBUTION_URL, async () => {
      await pending;
      return HttpResponse.json(mockRaceDistribution);
    }),
  );

  const { user } = setup();

  try {
    expect(
      screen.getByRole("heading", {
        name: "Race Distribution",
        level: 1,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText("Loading cohorts with race data..."),
    ).toBeInTheDocument();

    expect(
      await screen.findByText("Loading race distribution..."),
    ).toBeInTheDocument();

    expect(
      screen.queryByText("No race selections found"),
    ).not.toBeInTheDocument();
  } finally {
    release();
  }

  const chart = await findChart();

  expect(within(chart).getByText("Selected cohorts: 2")).toBeInTheDocument();

  expect(within(chart).getByText("White: 95")).toBeInTheDocument();
  expect(within(chart).getByText("Asian: 30")).toBeInTheDocument();

  const input = screen.getByRole("combobox", { name: "Cohort" });

  expect(input).toHaveValue("");
  expect(input).toHaveAttribute("placeholder", "All cohorts");

  server.resetHandlers();

  await user.type(input, "Study A");

  await user.click(await screen.findByRole("option", { name: "Study A" }));

  expect(await screen.findByText("White: 60")).toBeInTheDocument();

  const filteredChart = await findChart();

  expect(
    within(filteredChart).getByText("Selected cohorts: 1"),
  ).toBeInTheDocument();

  expect(within(filteredChart).getByText("Asian: 20")).toBeInTheDocument();

  expect(input).toHaveValue("Study A");

  await user.click(
    screen.getByRole("button", { name: "Clear cohort selection" }),
  );

  expect(await screen.findByText("White: 95")).toBeInTheDocument();
  expect(screen.getByText("Selected cohorts: 2")).toBeInTheDocument();
  expect(input).toHaveValue("");
});

it("recovers from an initial cohort request failure", async () => {
  failRequest(COHORTS_URL);

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load cohorts with race data. Service unavailable",
  );

  expect(
    screen.queryByRole("combobox", { name: "Cohort" }),
  ).not.toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Selection distribution" }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(await findChart()).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("recovers from an initial distribution request failure", async () => {
  failRequest(DISTRIBUTION_URL);

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load race distribution. Service unavailable",
  );

  expect(screen.getByRole("combobox", { name: "Cohort" })).toBeEnabled();

  expect(
    screen.queryByText("No race selections found"),
  ).not.toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Race distribution chart" }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(await findChart()).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("displays an empty state when no cohorts have race data", async () => {
  server.use(http.get(COHORTS_URL, () => HttpResponse.json([])));

  setup();

  expect(await screen.findByText("No race data available")).toBeInTheDocument();

  expect(
    screen.queryByRole("combobox", { name: "Cohort" }),
  ).not.toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Selection distribution" }),
  ).not.toBeInTheDocument();
});

it.each([
  {
    label: "empty distribution",
    rows: [],
  },
  {
    label: "zero selections",
    rows: [{ ...mockRaceDistribution[0], value: 0 }],
  },
])("displays an empty state for $label", async ({ rows }) => {
  server.use(http.get(DISTRIBUTION_URL, () => HttpResponse.json(rows)));

  setup();

  expect(
    await screen.findByText("No race selections found"),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Race distribution chart" }),
  ).not.toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("preserves available cohorts when refreshing fails", async () => {
  const { user, queryClient } = setup();

  const chart = await findChart();

  failRequest(COHORTS_URL);

  await act(async () => {
    await queryClient.invalidateQueries({
      queryKey: raceQueries.cohorts().queryKey,
    });
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not refresh available cohorts. Showing previously loaded options.",
  );

  expect(screen.getByRole("combobox", { name: "Cohort" })).toBeEnabled();

  expect(chart).toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  expect(chart).toBeInTheDocument();
});

it.each([
  {
    label: "positive selections",
    rows: mockRaceDistribution,
    cachedText: "White: 95",
  },
  {
    label: "empty selections",
    rows: [],
    cachedText: "No race selections found",
  },
])(
  "preserves cached $label during updates and failed refreshes",
  async ({ rows, cachedText }) => {
    server.use(http.get(DISTRIBUTION_URL, () => HttpResponse.json(rows)));

    const { user, queryClient } = setup();

    expect(await screen.findByText(cachedText)).toBeInTheDocument();

    let release!: () => void;

    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });

    server.use(
      http.get(DISTRIBUTION_URL, async () => {
        await pending;

        return HttpResponse.json(
          { detail: "Service unavailable" },
          { status: 503 },
        );
      }),
    );

    try {
      act(() => {
        void queryClient.invalidateQueries({
          queryKey: raceQueries.distribution(mockCohorts).queryKey,
        });
      });

      expect(
        await screen.findByText("Updating race distribution..."),
      ).toBeInTheDocument();

      expect(screen.getByText(cachedText)).toBeInTheDocument();
    } finally {
      release();
    }

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not refresh race distribution. Showing cached data.",
    );

    expect(screen.getByText(cachedText)).toBeInTheDocument();

    expect(
      screen.queryByText("Updating race distribution..."),
    ).not.toBeInTheDocument();

    server.resetHandlers();

    await user.click(screen.getByRole("button", { name: "Retry refresh" }));

    expect(await findChart()).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  },
);
