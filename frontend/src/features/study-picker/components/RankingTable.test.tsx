// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import type { Metadata } from "@/lib/api/cohorts";
import {
  mockMetadata,
  mockRankings,
  mockVariables,
} from "@/test/mocks/handlers";

import { useRankingTable } from "../hooks/useRankingTable";
import type { RankedCohort } from "../types";
import { RankingTable } from "./RankingTable";

interface TestTableProps {
  rankings?: readonly RankedCohort[];
  metadata?: Metadata;
}

function TestTable({
  rankings = mockRankings,
  metadata = mockMetadata,
}: TestTableProps) {
  const table = useRankingTable(rankings, metadata, mockVariables);

  return (
    <MemoryRouter>
      <RankingTable table={table} />
    </MemoryRouter>
  );
}

it("renders ranked cohorts and their variable availability", () => {
  render(<TestTable rankings={mockRankings.toReversed()} />);

  const table = screen.getByRole("table", {
    name: "Cohorts ranked by variable availability",
  });

  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent),
  ).toEqual([
    "Cohort (Ranked)",
    "Variable Match",
    "Missing Variables",
    "Longitudinal",
    "Data Access",
  ]);

  const rows = within(table).getAllByRole("row").slice(1);

  expect(rows).toHaveLength(2);

  const [rowB, rowA] = rows;

  expect(
    within(rowB)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "1Study B",
    "1/2 (50.0%)",
    "Motor score",
    "View availability",
    "Not available",
  ]);

  expect(
    within(rowA)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "2Study A",
    "2/2 (100.0%)",
    "All found",
    "View availability",
    "Apply for access",
  ]);

  expect(
    within(rowB).getByRole("link", {
      name: /View longitudinal measurement availability for Study B/,
    }),
  ).toHaveAttribute("href", "/plot-longitudinal?cohort=Study+B&variables=Age");

  expect(
    within(rowA).getByRole("link", {
      name: /Apply for access to Study A/,
    }),
  ).toHaveAttribute("href", "https://example.test/study-a");
});

it("renders ranking results without cohort metadata", () => {
  render(<TestTable rankings={[mockRankings[0]]} metadata={{}} />);

  expect(
    screen.getByRole("cell", { name: "2/2 (100.0%)" }),
  ).toBeInTheDocument();

  expect(screen.getByRole("cell", { name: "All found" })).toBeInTheDocument();

  expect(screen.getByRole("cell", { name: "Unknown" })).toBeInTheDocument();

  expect(
    screen.getByRole("cell", { name: "Not available" }),
  ).toBeInTheDocument();

  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("renders an empty state spanning all columns", () => {
  render(<TestTable rankings={[]} />);

  expect(
    screen.getByRole("cell", {
      name: "No cohorts matched the selected variables.",
    }),
  ).toHaveAttribute("colspan", "5");
});
