// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import type { CohortData } from "@/lib/api/cohorts";
import { mockMetadata } from "@/test/mocks/handlers";

import { useCohortsTable } from "../hooks/useCohortsTable";
import { CohortsTable } from "./CohortsTable";

const studyA: CohortData = {
  cohort: "Study A",
  ...mockMetadata["Study A"],
  doi: "https://doi.org/10.0000/study-a",
};

const studyB: CohortData = {
  cohort: "Study B",
  ...mockMetadata["Study B"],
};

const cohorts = [studyB, studyA];

function TestTable({ data = cohorts }: { data?: CohortData[] }) {
  const table = useCohortsTable(data);

  return <CohortsTable table={table} />;
}

function getCohortOrder() {
  return screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => within(row).getAllByRole("cell")[0]?.textContent);
}

it("renders cohort metadata in an accessible comparison table", () => {
  render(<TestTable />);

  expect(
    screen.getByRole("region", { name: "Cohort comparison table" }),
  ).toHaveAttribute("tabindex", "0");

  const table = screen.getByRole("table", {
    name: "Cohort study comparison",
  });

  expect(
    within(table)
      .getAllByRole("columnheader")
      .map((header) => header.textContent),
  ).toEqual([
    "Cohort",
    "Participants",
    "Control",
    "Prodromal",
    "PD",
    "≥ 2 Visits",
    "Follow-up",
    "Location",
    "Reference",
    "Data Access",
  ]);

  const rowA = within(table).getByRole("row", { name: /^Study A\b/ });
  const rowB = within(table).getByRole("row", { name: /^Study B\b/ });

  expect(
    within(rowA)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "Study A",
    "100",
    "30",
    "10",
    "60",
    "80",
    "12 months",
    "Germany",
    "DOI",
    "Apply",
  ]);

  expect(
    within(rowB)
      .getAllByRole("cell")
      .map((cell) => cell.textContent),
  ).toEqual([
    "Study B",
    "50",
    "20",
    "0",
    "30",
    "40",
    "6 months",
    "United Kingdom",
    "N/R",
    "—",
  ]);

  expect(
    within(table).queryByRole("button", {
      name: /^(Follow-up|Reference|Data Access)$/,
    }),
  ).not.toBeInTheDocument();
});

it("sorts rows through column headers and updates aria-sort", async () => {
  const user = userEvent.setup();

  render(<TestTable />);

  const cohortHeader = screen.getByRole("columnheader", {
    name: "Cohort",
  });

  const participantsHeader = screen.getByRole("columnheader", {
    name: "Participants",
  });

  const sortButton = within(participantsHeader).getByRole("button");

  expect(getCohortOrder()).toEqual(["Study A", "Study B"]);
  expect(cohortHeader).toHaveAttribute("aria-sort", "ascending");

  await user.click(sortButton);

  expect(getCohortOrder()).toEqual(["Study B", "Study A"]);
  expect(participantsHeader).toHaveAttribute("aria-sort", "ascending");
  expect(cohortHeader).not.toHaveAttribute("aria-sort");

  await user.click(sortButton);

  expect(getCohortOrder()).toEqual(["Study A", "Study B"]);
  expect(participantsHeader).toHaveAttribute("aria-sort", "descending");
});

it.each([
  {
    name: "Open reference for Study A",
    href: "https://doi.org/10.0000/study-a",
  },
  {
    name: "Apply for data access to Study A",
    href: "https://example.test/study-a",
  },
])("renders a safe external link for $name", ({ name, href }) => {
  render(<TestTable />);

  const link = screen.getByRole("link", { name });

  expect(link).toHaveAttribute("href", href);
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("displays consortium access instead of an application link", () => {
  render(
    <TestTable
      data={[
        {
          ...studyA,
          link: "Shared by consortium",
        },
      ]}
    />,
  );

  expect(screen.getByRole("cell", { name: "Consortium" })).toBeInTheDocument();

  expect(
    screen.queryByRole("link", { name: /Apply for data access/ }),
  ).not.toBeInTheDocument();
});

it("handles missing metadata and unsafe external links", () => {
  render(
    <TestTable
      data={[
        {
          ...studyA,
          participants: null,
          controlParticipants: null,
          prodromalParticipants: null,
          pdParticipants: null,
          longitudinalParticipants: null,
          followUpInterval: null,
          location: null,
          doi: "javascript:alert(1)",
          link: "javascript:alert(1)",
        },
      ]}
    />,
  );

  expect(screen.getAllByRole("cell", { name: "N/R" })).toHaveLength(8);
  expect(screen.getByRole("cell", { name: "—" })).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it("renders an empty state spanning all columns", () => {
  render(<TestTable data={[]} />);

  expect(
    screen.getByRole("cell", { name: "No cohort data available." }),
  ).toHaveAttribute("colspan", "10");
});
