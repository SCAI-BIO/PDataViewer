// @vitest-environment jsdom

import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import type { BiomarkerBoxplot } from "../components/BiomarkerBoxplot";
import { biomarkerQueries } from "../queries";
import { BiomarkersPage } from "./BiomarkersPage";

function MockBiomarkerBoxplot({
  title,
  distributions,
}: ComponentProps<typeof BiomarkerBoxplot>) {
  return (
    <section aria-label="Biomarker boxplot">
      <h3>{title}</h3>
      <ul>
        {distributions.map((group) => (
          <li key={group.label}>
            {group.label}: {group.values.join(", ")}
          </li>
        ))}
      </ul>
    </section>
  );
}

vi.mock("../components/BiomarkerBoxplot", () => ({
  BiomarkerBoxplot: MockBiomarkerBoxplot,
}));

const MEASUREMENTS_URL = `${TEST_API_URL}/biomarkers/cohorts/:cohort/diagnoses/:diagnosis`;

const HC = "Study A (HC Group)";
const PD = "Study A (PD Group)";
const STUDY_B_PD = "Study B (PD Group)";

type TestUser = ReturnType<typeof renderWithProviders>["user"];

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function setup() {
  return renderWithProviders(<BiomarkersPage />, { route: "/biomarkers" });
}

function failRequest(path: string) {
  server.use(
    http.get(`${TEST_API_URL}${path}`, () =>
      HttpResponse.json({ detail: "Service unavailable" }, { status: 503 }),
    ),
  );
}

function deferMeasurements(values: number[]) {
  let release: (() => void) | undefined;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.get(MEASUREMENTS_URL, async () => {
      await pending;
      return HttpResponse.json(values);
    }),
  );

  return () => release?.();
}

async function selectOption(user: TestUser, name: string, value: string) {
  const input = await screen.findByRole("combobox", { name });

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  await user.clear(input);
  await user.type(input, value);

  await user.click(await screen.findByRole("option", { name: value }));
}

async function selectBiomarker(user: TestUser, value = "Age") {
  await selectOption(user, "Biomarker", value);
}

async function selectGroup(user: TestUser, value: string) {
  await selectOption(user, "Cohort and diagnosis groups", value);
  await user.keyboard("{Escape}");
}

it("loads biomarkers and completes the distribution comparison workflow", async () => {
  const { user } = setup();

  expect(
    screen.getByRole("heading", { name: "Biomarkers", level: 1 }),
  ).toBeInTheDocument();

  expect(screen.getByRole("combobox", { name: "Biomarker" })).toBeDisabled();

  expect(screen.getByText("Loading available options.")).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Cohorts with measurements" }),
  ).not.toBeInTheDocument();

  await selectBiomarker(user);

  const cohorts = screen.getByRole("region", {
    name: "Cohorts with measurements",
  });

  expect(await within(cohorts).findByText("Study A")).toBeInTheDocument();
  expect(within(cohorts).getByText("Study B")).toBeInTheDocument();

  await selectGroup(user, HC);

  const chart = await screen.findByRole("region", {
    name: "Biomarker boxplot",
  });

  expect(within(chart).getByText(`${HC}: 50, 55, 60`)).toBeInTheDocument();

  await selectGroup(user, PD);

  expect(
    await within(chart).findByText(`${PD}: 65, 70, 75`),
  ).toBeInTheDocument();

  expect(screen.getByText("2 selected")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Clear all" }));

  expect(
    screen.queryByRole("region", { name: "Distribution comparison" }),
  ).not.toBeInTheDocument();

  await user.click(
    screen.getByRole("button", { name: "Clear biomarker selection" }),
  );

  expect(
    screen.queryByRole("region", { name: "Cohorts with measurements" }),
  ).not.toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Select groups to compare" }),
  ).not.toBeInTheDocument();

  await selectBiomarker(user, "Motor score");
  await selectGroup(user, PD);

  const motorChart = await screen.findByRole("region", {
    name: "Biomarker boxplot",
  });

  expect(within(motorChart).getByText(`${PD}: 10, 20, 30`)).toBeInTheDocument();
});

it("recovers from an initial biomarker request failure", async () => {
  failRequest("/biomarkers/");

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load available biomarkers. Service unavailable",
  );

  const input = screen.getByRole("combobox", { name: "Biomarker" });

  expect(input).toBeDisabled();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it.each([
  {
    path: "/biomarkers/cohorts",
    message: "Could not load cohort information for Age.",
  },
  {
    path: "/biomarkers/diagnoses",
    message: "Could not load diagnosis options for Age.",
  },
])(
  "recovers from dependent request failures: $path",
  async ({ path, message }) => {
    failRequest(path);

    const { user } = setup();

    await selectBiomarker(user);

    expect(await screen.findByRole("alert")).toHaveTextContent(message);

    server.resetHandlers();

    await user.click(screen.getByRole("button", { name: "Retry" }));

    const input = await screen.findByRole("combobox", {
      name: "Cohort and diagnosis groups",
    });

    await waitFor(() => {
      expect(input).toBeEnabled();
    });

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  },
);

it.each([
  {
    path: "/biomarkers/cohorts",
    message: "No cohorts available",
  },
  {
    path: "/biomarkers/diagnoses",
    message: "No diagnosis groups available",
  },
])("displays empty dependent results: $path", async ({ path, message }) => {
  server.use(http.get(`${TEST_API_URL}${path}`, () => HttpResponse.json([])));

  const { user } = setup();

  await selectBiomarker(user);

  expect(await screen.findByText(message)).toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Distribution comparison" }),
  ).not.toBeInTheDocument();
});

it("continues without cohort metadata when default colors are needed", async () => {
  failRequest("/cohorts/metadata");

  const { user } = setup();

  await selectBiomarker(user);

  expect(
    await screen.findByText(
      "Cohort metadata could not be loaded. Default chart colors will be used.",
    ),
  ).toBeInTheDocument();

  await selectGroup(user, HC);

  expect(
    await screen.findByRole("region", { name: "Biomarker boxplot" }),
  ).toBeInTheDocument();
});

it("preserves successful distributions and retries failed groups", async () => {
  server.use(
    http.get(MEASUREMENTS_URL, ({ params }) => {
      if (params.diagnosis === "HC") {
        return HttpResponse.json([50, 55, 60]);
      }

      if (params.cohort === "Study B") {
        return HttpResponse.json([]);
      }

      return HttpResponse.json(
        { detail: "Measurements unavailable" },
        { status: 503 },
      );
    }),
  );

  const { user } = setup();

  await selectBiomarker(user);
  await selectGroup(user, HC);
  await selectGroup(user, PD);
  await selectGroup(user, STUDY_B_PD);

  const alert = await screen.findByRole("alert");

  expect(alert).toHaveTextContent("Failed to load 1 group.");
  expect(alert).toHaveTextContent(`${PD}: Measurements unavailable`);

  expect(
    await screen.findByText(
      `No valid numerical measurements were returned for: ${STUDY_B_PD}.`,
    ),
  ).toBeInTheDocument();

  const chart = await screen.findByRole("region", {
    name: "Biomarker boxplot",
  });

  expect(within(chart).getAllByRole("listitem")).toHaveLength(1);
  expect(within(chart).getByText(`${HC}: 50, 55, 60`)).toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry failed groups" }));

  expect(
    await within(chart).findByText(`${PD}: 65, 70, 75`),
  ).toBeInTheDocument();

  expect(within(chart).getAllByRole("listitem")).toHaveLength(2);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("displays an empty visualization state without usable measurements", async () => {
  server.use(http.get(MEASUREMENTS_URL, () => HttpResponse.json([])));

  const { user } = setup();

  await selectBiomarker(user);
  await selectGroup(user, HC);

  expect(
    await screen.findByText("No biomarker measurements to visualize"),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Biomarker boxplot" }),
  ).not.toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("distinguishes initial measurement loading from background updates", async () => {
  const { user, queryClient } = setup();

  await selectBiomarker(user);

  const releaseInitial = deferMeasurements([50, 55, 60]);

  try {
    await selectGroup(user, HC);

    expect(
      screen.getByText("Loading biomarker measurements..."),
    ).toBeInTheDocument();
  } finally {
    releaseInitial();
  }

  const chart = await screen.findByRole("region", {
    name: "Biomarker boxplot",
  });

  const releaseUpdate = deferMeasurements([51, 56, 61]);

  try {
    act(() => {
      void queryClient.invalidateQueries({
        queryKey: biomarkerQueries.measurements({
          biomarker: "Age",
          cohort: "Study A",
          diagnosis: "HC",
        }).queryKey,
      });
    });

    expect(
      await screen.findByText("Updating measurements..."),
    ).toBeInTheDocument();

    expect(within(chart).getByText(`${HC}: 50, 55, 60`)).toBeInTheDocument();
  } finally {
    releaseUpdate();
  }

  expect(
    await within(chart).findByText(`${HC}: 51, 56, 61`),
  ).toBeInTheDocument();

  expect(
    screen.queryByText("Updating measurements..."),
  ).not.toBeInTheDocument();
});
