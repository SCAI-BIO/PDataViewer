// @vitest-environment jsdom

import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";

import { mockLongitudinalData, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import type { LongitudinalChart } from "../components/LongitudinalChart";
import { CohortLongitudinalPage } from "./CohortLongitudinalPage";

function MockLongitudinalChart({
  title,
  series,
  seriesType,
}: ComponentProps<typeof LongitudinalChart>) {
  return (
    <section aria-label="Longitudinal chart" data-series-type={seriesType}>
      <h2>{title}</h2>

      <ul>
        {series.map((item) => (
          <li key={item.name}>
            {item.name}:{" "}
            {item.points.map((point) => point.retentionPercent).join(", ")}
          </li>
        ))}
      </ul>
    </section>
  );
}

vi.mock("../components/LongitudinalChart", () => ({
  LongitudinalChart: MockLongitudinalChart,
}));

const MEASUREMENTS_URL = `${TEST_API_URL}/longitudinal/:variable/:cohort`;

const studyAData = mockLongitudinalData.filter(
  (row) => row.cohort === "Study A",
);

function setup(search = "?cohort=Study+A&variables=Age&variables=Study+Visit") {
  return renderWithProviders(<CohortLongitudinalPage />, {
    route: `/plot-longitudinal${search}`,
  });
}

function findChart() {
  return screen.findByRole("region", {
    name: "Longitudinal chart",
  });
}

it.each([
  "",
  "?variables=Age",
  "?cohort=Study+A",
  "?cohort=Study+A&variables=++",
  "?cohort=++&variables=Age",
])("handles missing or invalid URL parameters: %s", (search) => {
  const fetch = vi.spyOn(globalThis, "fetch");

  setup(search);

  expect(
    screen.getByText("No cohort or variables selected"),
  ).toBeInTheDocument();

  expect(
    screen.getByRole("link", {
      name: "Choose different variables",
    }),
  ).toHaveAttribute("href", "/study-picker");

  expect(
    screen.queryByRole("region", {
      name: "Selected study information",
    }),
  ).not.toBeInTheDocument();

  expect(fetch).not.toHaveBeenCalled();
});

it("normalizes URL parameters and renders the selected variable series", async () => {
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.get(MEASUREMENTS_URL, async () => {
      await pending;
      return HttpResponse.json(studyAData);
    }),
  );

  const { user } = setup(
    "?cohort=+Study+A+&variables=+Age+&variables=Age&variables=Study+Visit&variables=",
  );

  try {
    expect(
      screen.getByRole("heading", {
        name: "Measurement Availability by Variable",
        level: 1,
      }),
    ).toBeInTheDocument();

    const information = screen.getByRole("region", {
      name: "Selected study information",
    });

    expect(within(information).getByText("Study A")).toBeInTheDocument();

    const summary = within(information).getByText("Selected variables (2)");

    await user.click(summary);

    expect(
      within(information)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["Age", "Study Visit"]);

    expect(
      screen.getByText("Loading longitudinal measurements..."),
    ).toBeInTheDocument();
  } finally {
    release();
  }

  const chart = await findChart();

  expect(chart).toHaveAttribute("data-series-type", "variable");

  expect(
    within(chart).getByRole("heading", {
      name: "Measurement availability — Study A",
    }),
  ).toBeInTheDocument();

  expect(
    within(chart)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual(["Age: 80, 60", "Study Visit: 80, 60"]);

  expect(
    screen.queryByText("Loading longitudinal measurements..."),
  ).not.toBeInTheDocument();
});

it("displays successful series alongside failed and unavailable variables", async () => {
  server.use(
    http.get(MEASUREMENTS_URL, ({ params }) => {
      switch (params.variable) {
        case "Age":
          return HttpResponse.json(studyAData);

        case "Study Visit":
          return HttpResponse.json(
            { detail: "Measurements unavailable" },
            { status: 503 },
          );

        default:
          return HttpResponse.json([]);
      }
    }),
  );

  const { user } = setup(
    "?cohort=Study+A&variables=Age&variables=Study+Visit&variables=Unknown",
  );

  const alert = await screen.findByRole("alert");

  expect(alert).toHaveTextContent("Some variables could not be loaded (1).");

  expect(alert).toHaveTextContent("Study Visit: Measurements unavailable");

  expect(
    screen.getByText("No usable measurements were found for: Unknown."),
  ).toBeInTheDocument();

  const chart = await findChart();

  expect(within(chart).getByText("Age: 80, 60")).toBeInTheDocument();

  expect(within(chart).getAllByRole("listitem")).toHaveLength(1);

  server.resetHandlers();

  await user.click(
    screen.getByRole("button", { name: "Retry failed requests" }),
  );

  const updatedChart = await findChart();

  expect(
    await within(updatedChart).findByText("Study Visit: 80, 60"),
  ).toBeInTheDocument();

  expect(within(updatedChart).getByText("Age: 80, 60")).toBeInTheDocument();

  expect(
    screen.getByText("No usable measurements were found for: Unknown."),
  ).toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("displays a recoverable error when all requests fail", async () => {
  server.use(
    http.get(MEASUREMENTS_URL, () =>
      HttpResponse.json(
        { detail: "Measurements unavailable" },
        { status: 503 },
      ),
    ),
  );

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Some variables could not be loaded (2).",
  );

  expect(screen.getByText("No measurements to visualize")).toBeInTheDocument();

  expect(
    screen.getByText(
      "None of the selected variables could be loaded successfully. Use the retry action above to try again.",
    ),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Longitudinal chart" }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(
    screen.getByRole("button", { name: "Retry failed requests" }),
  );

  expect(await findChart()).toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  expect(
    screen.queryByText("No measurements to visualize"),
  ).not.toBeInTheDocument();
});

it.each([
  {
    label: "empty measurements",
    data: [],
  },
  {
    label: "invalid participant counts",
    data: [
      {
        ...mockLongitudinalData[0],
        totalPatientCount: 0,
      },
    ],
  },
])("displays an empty state for $label", async ({ data }) => {
  server.use(http.get(MEASUREMENTS_URL, () => HttpResponse.json(data)));

  setup();

  expect(
    await screen.findByText("No measurements to visualize"),
  ).toBeInTheDocument();

  expect(
    screen.getByText(
      "No usable longitudinal measurements were found for the selected cohort and variables.",
    ),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Longitudinal chart" }),
  ).not.toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
