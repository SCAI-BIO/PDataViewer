// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import type { CohortData } from "@/lib/api/cohorts";
import { mockMetadata } from "@/test/mocks/handlers";

import { CohortCard } from "./CohortCard";

const cohort: CohortData = {
  cohort: "Study A",
  ...mockMetadata["Study A"],
  doi: "https://doi.org/10.0000/study-a",
};

it("renders cohort information and expandable study details", async () => {
  const user = userEvent.setup();

  render(<CohortCard cohort={cohort} />);

  expect(screen.getByRole("heading", { name: "Study A" })).toBeInTheDocument();

  expect(screen.getByText("100")).toBeInTheDocument();
  expect(screen.getByText("Germany")).toBeInTheDocument();

  const summary = screen.getByText("Study details");
  const details = summary.closest("details");

  expect(details).not.toHaveAttribute("open");

  await user.click(summary);

  expect(details).toHaveAttribute("open");

  expect(
    screen.getByText("Control participants").nextElementSibling,
  ).toHaveTextContent("30");

  expect(
    screen.getByText("Prodromal participants").nextElementSibling,
  ).toHaveTextContent("10");

  expect(
    screen.getByText("PD participants").nextElementSibling,
  ).toHaveTextContent("60");

  expect(
    screen.getByText("Participants with ≥ 2 visits").nextElementSibling,
  ).toHaveTextContent("80");

  expect(screen.getByText("12 months")).toBeInTheDocument();

  await user.click(summary);

  expect(details).not.toHaveAttribute("open");
});

it.each([
  {
    name: /Reference for Study A/,
    href: "https://doi.org/10.0000/study-a",
  },
  {
    name: /Apply for data access to Study A/,
    href: "https://example.test/study-a",
  },
])("renders a safe external link for $name", ({ name, href }) => {
  render(<CohortCard cohort={cohort} />);

  const link = screen.getByRole("link", { name });

  expect(link).toHaveAttribute("href", href);
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("displays consortium access instead of an application link", () => {
  render(
    <CohortCard
      cohort={{
        ...cohort,
        link: "Shared by consortium",
      }}
    />,
  );

  expect(screen.getByText("Consortium access")).toBeInTheDocument();

  expect(
    screen.queryByRole("link", { name: /Apply for data access/ }),
  ).not.toBeInTheDocument();
});

it.each([
  { doi: null, link: null },
  { doi: "javascript:alert(1)", link: "javascript:alert(1)" },
])(
  "handles missing metadata and unavailable or unsafe links ($doi)",
  ({ doi, link }) => {
    render(
      <CohortCard
        cohort={{
          ...cohort,
          participants: null,
          controlParticipants: null,
          prodromalParticipants: null,
          pdParticipants: null,
          longitudinalParticipants: null,
          followUpInterval: null,
          location: null,
          doi,
          link,
        }}
      />,
    );

    expect(screen.getAllByText("N/R")).toHaveLength(5);
    expect(screen.getAllByText("Not reported")).toHaveLength(2);

    expect(
      screen.getByText("Data access link not available"),
    ).toBeInTheDocument();

    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  },
);
