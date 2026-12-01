// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import {
  mockMetadata,
  mockRankings,
  mockVariables,
} from "@/test/mocks/handlers";

import { RankingResults } from "./RankingResults";

it("renders ranked cohorts and switches between comparison views", async () => {
  const user = userEvent.setup();

  render(
    <MemoryRouter>
      <RankingResults
        rankings={mockRankings}
        metadata={mockMetadata}
        submittedVariables={mockVariables}
      />
    </MemoryRouter>,
  );

  const results = screen.getByRole("region", {
    name: "Ranked cohorts",
  });

  const cards = within(results).getAllByRole("article");

  expect(cards).toHaveLength(2);

  expect(
    cards.map((card) => within(card).getByRole("heading").textContent),
  ).toEqual(["Study A", "Study B"]);

  const table = within(results).getByRole("table", {
    name: "Cohorts ranked by variable availability",
  });

  expect(within(table).getAllByRole("row")).toHaveLength(3);

  const cardContainer = cards[0].parentElement;

  expect(cardContainer).not.toHaveClass("hidden");
  expect(table.closest(".hidden")).not.toBeNull();

  await user.click(screen.getByRole("button", { name: "Compare in table" }));

  expect(cardContainer).toHaveClass("hidden");
  expect(table.closest(".hidden")).toBeNull();

  expect(
    screen.getByText("Swipe horizontally to see all columns."),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Show cards" }));

  expect(cardContainer).not.toHaveClass("hidden");
  expect(table.closest(".hidden")).not.toBeNull();

  expect(
    screen.queryByText("Swipe horizontally to see all columns."),
  ).not.toBeInTheDocument();

  expect(
    screen.getByRole("button", { name: "Compare in table" }),
  ).toBeInTheDocument();
});

it("renders an empty state without ranking results", () => {
  render(
    <RankingResults
      rankings={[]}
      metadata={mockMetadata}
      submittedVariables={mockVariables}
    />,
  );

  expect(screen.getByText("No matching cohorts found")).toBeInTheDocument();

  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();

  expect(
    screen.queryByRole("button", { name: "Compare in table" }),
  ).not.toBeInTheDocument();
});
