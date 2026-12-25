// @vitest-environment jsdom

import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { mockLongitudinalData, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import type { LongitudinalChart } from "../components/LongitudinalChart";
import { longitudinalQueries } from "../queries";
import { LongitudinalPage } from "./LongitudinalPage";

function MockLongitudinalChart({
  title,
  series,
  colors,
}: ComponentProps<typeof LongitudinalChart>) {
  return (
    <section aria-label="Longitudinal chart">
      <h2>{title}</h2>
      <ul>
        {series.map((item) => (
          <li key={item.name} data-color={colors?.[item.name]}>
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

const VARIABLES_URL = `${TEST_API_URL}/longitudinal/`;
const MEASUREMENTS_URL = `${TEST_API_URL}/longitudinal/:variable`;

type TestUser = ReturnType<typeof renderWithProviders>["user"];

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function setup() {
  return renderWithProviders(<LongitudinalPage />, { route: "/longitudinal" });
}

function getVariableInput() {
  return screen.getByRole("combobox", { name: "Variable" });
}

function findChart() {
  return screen.findByRole("region", { name: "Longitudinal chart" });
}

function failRequest(url: string) {
  server.use(
    http.get(url, () =>
      HttpResponse.json({ detail: "Service unavailable" }, { status: 503 }),
    ),
  );
}

async function selectVariable(user: TestUser, variable: string) {
  const input = getVariableInput();

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  await user.clear(input);
  await user.type(input, variable);

  await user.click(await screen.findByRole("option", { name: variable }));
}

it("selects Study Visit by default and supports changing and clearing the variable", async () => {
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.get(MEASUREMENTS_URL, async () => {
      await pending;
      return HttpResponse.json(mockLongitudinalData);
    }),
  );

  const { user } = setup();

  try {
    expect(
      screen.getByRole("heading", {
        name: "Longitudinal Measurement Availability",
        level: 1,
      }),
    ).toBeInTheDocument();

    expect(getVariableInput()).toBeDisabled();

    expect(screen.getByText("Loading available options.")).toBeInTheDocument();

    expect(
      await screen.findByText("Loading longitudinal measurements..."),
    ).toBeInTheDocument();

    expect(getVariableInput()).toHaveValue("Study Visit");

    expect(
      screen.getByRole("region", {
        name: "Longitudinal visualization",
      }),
    ).toHaveAttribute("aria-busy", "true");
  } finally {
    release();
  }

  const chart = await findChart();

  expect(
    within(chart).getByRole("heading", {
      name: "Measurement availability: Study Visit",
    }),
  ).toBeInTheDocument();

  expect(within(chart).getByText("Study A: 80, 60")).toBeInTheDocument();
  expect(within(chart).getByText("Study B: 80, 60")).toBeInTheDocument();

  expect(
    screen.getByRole("region", {
      name: "Longitudinal visualization",
    }),
  ).toHaveAttribute("aria-busy", "false");

  await waitFor(() => {
    expect(within(chart).getByText("Study A: 80, 60")).toHaveAttribute(
      "data-color",
      "#2563eb",
    );
  });

  server.use(
    http.get(`${TEST_API_URL}/longitudinal/Age`, () =>
      HttpResponse.json([
        {
          cohort: "Study A",
          months: 6,
          patientCount: 25,
          totalPatientCount: 50,
        },
      ]),
    ),
  );

  await selectVariable(user, "Age");

  expect(
    await screen.findByRole("heading", {
      name: "Measurement availability: Age",
    }),
  ).toBeInTheDocument();

  const updatedChart = await findChart();

  expect(within(updatedChart).getByText("Study A: 50")).toBeInTheDocument();

  expect(within(updatedChart).queryByText(/Study B:/)).not.toBeInTheDocument();

  await user.click(
    screen.getByRole("button", { name: "Clear variable selection" }),
  );

  expect(getVariableInput()).toHaveValue("");

  expect(
    screen.queryByRole("region", {
      name: "Longitudinal visualization",
    }),
  ).not.toBeInTheDocument();
});

it("requires manual selection when Study Visit is unavailable", async () => {
  server.use(http.get(VARIABLES_URL, () => HttpResponse.json(["Age"])));

  const { user } = setup();

  await waitFor(() => {
    expect(getVariableInput()).toBeEnabled();
  });

  expect(getVariableInput()).toHaveValue("");

  expect(
    screen.queryByRole("region", {
      name: "Longitudinal visualization",
    }),
  ).not.toBeInTheDocument();

  await selectVariable(user, "Age");

  expect(
    await screen.findByRole("heading", {
      name: "Measurement availability: Age",
    }),
  ).toBeInTheDocument();
});

it("recovers from an initial variable request failure", async () => {
  failRequest(VARIABLES_URL);

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load longitudinal variables. Service unavailable",
  );

  expect(getVariableInput()).toBeDisabled();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(await findChart()).toBeInTheDocument();
  expect(getVariableInput()).toHaveValue("Study Visit");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("recovers from an initial measurement request failure", async () => {
  failRequest(MEASUREMENTS_URL);

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Failed to load measurements for Study Visit. Service unavailable",
  );

  expect(getVariableInput()).toBeEnabled();

  expect(
    screen.queryByRole("region", { name: "Longitudinal chart" }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(await findChart()).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  {
    url: VARIABLES_URL,
    queryKey: longitudinalQueries.variables().queryKey,
    message:
      "Could not refresh the variable list. Previously loaded options remain available.",
    retryLabel: "Retry",
  },
  {
    url: MEASUREMENTS_URL,
    queryKey: longitudinalQueries.byVariable("Study Visit").queryKey,
    message:
      "Could not refresh measurements. Displaying previously cached data.",
    retryLabel: "Retry refresh",
  },
])(
  "preserves cached data when refreshing $url fails",
  async ({ url, queryKey, message, retryLabel }) => {
    const { user, queryClient } = setup();

    const chart = await findChart();

    failRequest(url);

    await act(async () => {
      await queryClient.invalidateQueries({ queryKey });
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(message);

    expect(getVariableInput()).toBeEnabled();
    expect(getVariableInput()).toHaveValue("Study Visit");

    expect(within(chart).getByText("Study A: 80, 60")).toBeInTheDocument();

    server.resetHandlers();

    await user.click(screen.getByRole("button", { name: retryLabel }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    expect(chart).toBeInTheDocument();
  },
);

it.each([
  {
    label: "empty response",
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
    await screen.findByText("No longitudinal measurements available"),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Longitudinal chart" }),
  ).not.toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("renders measurements without cohort metadata", async () => {
  failRequest(`${TEST_API_URL}/cohorts/metadata`);

  setup();

  expect(
    await screen.findByText(
      "Cohort colors could not be loaded. Using the default chart palette.",
    ),
  ).toBeInTheDocument();

  const chart = await findChart();

  expect(within(chart).getByText("Study A: 80, 60")).not.toHaveAttribute(
    "data-color",
  );

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
