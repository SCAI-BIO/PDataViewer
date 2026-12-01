// @vitest-environment jsdom

import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";

import { mockRankings, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import { StudyPickerPage } from "./StudyPickerPage";

const VARIABLES_URL = `${TEST_API_URL}/study-picker/variables`;
const RANK_URL = `${TEST_API_URL}/study-picker/rank`;

type TestUser = ReturnType<typeof renderWithProviders>["user"];

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function setup() {
  return renderWithProviders(<StudyPickerPage />);
}

async function selectVariable(user: TestUser, variable: string) {
  const input = screen.getByRole("combobox", {
    name: "Variables of interest",
  });

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  await user.clear(input);
  await user.type(input, variable);

  await user.click(await screen.findByRole("option", { name: variable }));

  await user.keyboard("{Escape}");
}

function findRankingTable() {
  return screen.findByRole("table", {
    name: "Cohorts ranked by variable availability",
  });
}

function failRanking() {
  server.use(
    http.post(RANK_URL, () =>
      HttpResponse.json({ detail: "Ranking unavailable" }, { status: 503 }),
    ),
  );
}

it("selects variables, submits rankings and invalidates outdated results", async () => {
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.post(RANK_URL, async () => {
      await pending;
      return HttpResponse.json(mockRankings);
    }),
  );

  const { user } = setup();

  expect(
    screen.getByRole("heading", { name: "Study Picker", level: 1 }),
  ).toBeInTheDocument();

  expect(
    screen.getByRole("combobox", { name: "Variables of interest" }),
  ).toBeDisabled();

  expect(screen.getByText("Loading available options.")).toBeInTheDocument();

  const rankButton = screen.getByRole("button", {
    name: "Rank cohorts",
  });

  expect(rankButton).toBeDisabled();

  await selectVariable(user, "Age");
  await selectVariable(user, "Motor score");

  expect(screen.getByText("2 selected")).toBeInTheDocument();
  expect(rankButton).toBeEnabled();

  expect(
    screen.queryByRole("region", { name: "Cohort ranking results" }),
  ).not.toBeInTheDocument();

  try {
    await user.click(rankButton);

    expect(
      await screen.findByText("Calculating cohort rankings..."),
    ).toBeInTheDocument();

    expect(screen.getByText("Ranking cohorts...")).toBeInTheDocument();
    expect(rankButton).toBeDisabled();
  } finally {
    release();
  }

  const table = await findRankingTable();

  expect(
    within(table).getByRole("cell", { name: "2/2 (100.0%)" }),
  ).toBeInTheDocument();

  expect(
    within(table).getByRole("cell", { name: "1/2 (50.0%)" }),
  ).toBeInTheDocument();

  expect(
    await within(table).findByRole("link", {
      name: /View longitudinal measurement availability for Study A/,
    }),
  ).toHaveAttribute(
    "href",
    "/plot-longitudinal?cohort=Study+A&variables=Age&variables=Motor+score",
  );

  expect(rankButton).toBeEnabled();

  // Changing the selection removes the previous ranking.
  await user.click(screen.getByRole("button", { name: "Remove Motor score" }));

  expect(screen.getByText("1 selected")).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Cohort ranking results" }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(rankButton);

  const updatedTable = await findRankingTable();

  expect(
    within(updatedTable).getAllByRole("cell", {
      name: "1/1 (100.0%)",
    }),
  ).toHaveLength(2);

  expect(
    within(updatedTable).getByRole("link", {
      name: /View longitudinal measurement availability for Study A/,
    }),
  ).toHaveAttribute("href", "/plot-longitudinal?cohort=Study+A&variables=Age");

  await user.click(screen.getByRole("button", { name: "Clear all" }));

  expect(rankButton).toBeDisabled();

  expect(
    screen.queryByRole("region", { name: "Cohort ranking results" }),
  ).not.toBeInTheDocument();
});

it("recovers from a variable request failure", async () => {
  server.use(
    http.get(VARIABLES_URL, () =>
      HttpResponse.json({ detail: "Variables unavailable" }, { status: 503 }),
    ),
  );

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load available variables. Variables unavailable",
  );

  const input = screen.getByRole("combobox", {
    name: "Variables of interest",
  });

  expect(input).toBeDisabled();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(input).toBeEnabled();
  });

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("recovers from an initial ranking failure", async () => {
  failRanking();

  const { user } = setup();

  await selectVariable(user, "Age");

  await user.click(screen.getByRole("button", { name: "Rank cohorts" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not retrieve cohort rankings. Ranking unavailable",
  );

  expect(screen.queryByRole("table")).not.toBeInTheDocument();

  expect(
    screen.queryByText("No matching cohorts found"),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(await findRankingTable()).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("preserves cached rankings when resubmitting the same selection fails", async () => {
  const { user } = setup();

  await selectVariable(user, "Age");

  await user.click(screen.getByRole("button", { name: "Rank cohorts" }));

  const table = await findRankingTable();

  failRanking();

  await user.click(screen.getByRole("button", { name: "Rank cohorts" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not retrieve cohort rankings. Ranking unavailable",
  );

  expect(table).toBeInTheDocument();

  expect(
    within(table).getAllByRole("cell", { name: "1/1 (100.0%)" }),
  ).toHaveLength(2);

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  expect(table).toBeInTheDocument();
});

it("displays an empty state when no cohorts match", async () => {
  server.use(http.post(RANK_URL, () => HttpResponse.json([])));

  const { user } = setup();

  await selectVariable(user, "Age");

  await user.click(screen.getByRole("button", { name: "Rank cohorts" }));

  expect(
    await screen.findByText("No matching cohorts found"),
  ).toBeInTheDocument();

  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("renders rankings when cohort metadata is unavailable", async () => {
  server.use(
    http.get(`${TEST_API_URL}/cohorts/metadata`, () =>
      HttpResponse.json({ detail: "Metadata unavailable" }, { status: 503 }),
    ),
  );

  const { user } = setup();

  await selectVariable(user, "Age");

  await user.click(screen.getByRole("button", { name: "Rank cohorts" }));

  expect(
    await screen.findByText(
      "Cohort metadata could not be loaded. Some colors and data-access links may be unavailable.",
    ),
  ).toBeInTheDocument();

  const table = await findRankingTable();

  expect(within(table).getAllByRole("cell", { name: "Unknown" })).toHaveLength(
    2,
  );

  expect(
    within(table).getAllByRole("cell", { name: "Not available" }),
  ).toHaveLength(2);

  expect(within(table).queryByRole("link")).not.toBeInTheDocument();
});
