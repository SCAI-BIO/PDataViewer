// @vitest-environment jsdom

import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";

import { cohortQueries } from "@/lib/queries/cohorts";
import { mockMetadata, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import { CohortsPage } from "./CohortsPage";

const METADATA_URL = `${TEST_API_URL}/cohorts/metadata`;

function setup() {
  return renderWithProviders(<CohortsPage />, { route: null });
}

function failMetadata() {
  server.use(
    http.get(METADATA_URL, () =>
      HttpResponse.json(
        { detail: "Cohort metadata unavailable" },
        { status: 503 },
      ),
    ),
  );
}

function getCardOrder() {
  return screen
    .getAllByRole("heading", { level: 2 })
    .map((heading) => heading.textContent);
}

function getTableOrder() {
  const table = screen.getByRole("table", {
    name: "Cohort study comparison",
  });

  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent);
}

it("loads cohort metadata and renders the overview", async () => {
  setup();

  expect(
    screen.getByRole("heading", { name: "Cohort Studies", level: 1 }),
  ).toBeInTheDocument();

  expect(screen.getByRole("status")).toHaveTextContent("Loading cohorts...");

  expect(screen.queryByRole("table")).not.toBeInTheDocument();

  await screen.findByRole("region", { name: "Cohort overview" });

  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(getCardOrder()).toEqual(["Study A", "Study B"]);
  expect(getTableOrder()).toEqual(["Study A", "Study B"]);
});

it("displays an initial request error and recovers on retry", async () => {
  failMetadata();

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load cohort data. Cohort metadata unavailable",
  );

  expect(screen.queryByRole("table")).not.toBeInTheDocument();

  server.use(http.get(METADATA_URL, () => HttpResponse.json(mockMetadata)));

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await screen.findByRole("region", { name: "Cohort overview" });

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(getTableOrder()).toEqual(["Study A", "Study B"]);
});

it("displays an empty state when no cohorts are returned", async () => {
  server.use(http.get(METADATA_URL, () => HttpResponse.json({})));

  setup();

  expect(await screen.findByText("No cohorts available")).toBeInTheDocument();

  expect(
    screen.getByText("No cohort records were returned by the server."),
  ).toBeInTheDocument();

  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("preserves cached cohort data when refreshing fails", async () => {
  const { user, queryClient } = setup();

  await screen.findByRole("region", { name: "Cohort overview" });

  failMetadata();

  await act(async () => {
    await queryClient.invalidateQueries({
      queryKey: cohortQueries.metadata().queryKey,
    });
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not refresh cohort data. Displaying previously cached information.",
  );

  expect(getCardOrder()).toEqual(["Study A", "Study B"]);
  expect(getTableOrder()).toEqual(["Study A", "Study B"]);

  server.use(http.get(METADATA_URL, () => HttpResponse.json(mockMetadata)));

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  expect(getTableOrder()).toEqual(["Study A", "Study B"]);
});

it("switches between cards and table comparison", async () => {
  const { user } = setup();

  await screen.findByRole("region", { name: "Cohort overview" });

  expect(screen.getAllByRole("article")).toHaveLength(2);

  await user.click(screen.getByRole("button", { name: "Compare in table" }));

  expect(screen.queryByRole("article")).not.toBeInTheDocument();

  expect(
    screen.getByRole("table", { name: "Cohort study comparison" }),
  ).toBeInTheDocument();

  expect(
    screen.getByText("Swipe horizontally to compare all columns."),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Show cards" }));

  expect(screen.getAllByRole("article")).toHaveLength(2);

  expect(
    screen.queryByText("Swipe horizontally to compare all columns."),
  ).not.toBeInTheDocument();
});

it("applies mobile sorting controls to both cards and table rows", async () => {
  const { user } = setup();

  await screen.findByRole("region", { name: "Cohort overview" });

  const sortBy = screen.getByRole("combobox", { name: "Sort by" });

  expect(sortBy).toHaveValue("cohort");

  expect(
    within(sortBy)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual([
    "Cohort",
    "Participants",
    "Control",
    "Prodromal",
    "PD",
    "≥ 2 Visits",
    "Location",
  ]);

  await user.selectOptions(sortBy, "participants");

  expect(getCardOrder()).toEqual(["Study B", "Study A"]);
  expect(getTableOrder()).toEqual(["Study B", "Study A"]);

  await user.click(
    screen.getByRole("button", { name: /Switch to descending/ }),
  );

  expect(getCardOrder()).toEqual(["Study A", "Study B"]);
  expect(getTableOrder()).toEqual(["Study A", "Study B"]);

  expect(
    screen.getByRole("button", { name: /Switch to ascending/ }),
  ).toBeInTheDocument();

  expect(
    screen.getByRole("columnheader", { name: "Participants" }),
  ).toHaveAttribute("aria-sort", "descending");
});
