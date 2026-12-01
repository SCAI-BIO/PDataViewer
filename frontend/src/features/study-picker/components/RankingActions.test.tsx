// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import {
  mockMetadata,
  mockRankings,
  mockVariables,
} from "@/test/mocks/handlers";

import type { RankingRow } from "../utils/ranking";
import { DataAccessAction, LongitudinalAction } from "./RankingActions";

const row: RankingRow = {
  ...mockRankings[0],
  rank: 1,
  color: mockMetadata["Study A"].color,
  accessLink: mockMetadata["Study A"].link,
  availableVariables: mockVariables,
  longitudinalDataAvailable: true,
};

it("links to longitudinal availability for matched variables", () => {
  render(
    <MemoryRouter>
      <LongitudinalAction row={row} />
    </MemoryRouter>,
  );

  const link = screen.getByRole("link", {
    name: /View longitudinal measurement availability for Study A/,
  });

  expect(link).toHaveAttribute(
    "href",
    "/plot-longitudinal?cohort=Study+A&variables=Age&variables=Motor+score",
  );

  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it.each([
  {
    longitudinalDataAvailable: false,
    availableVariables: ["Age"],
    label: "Data unavailable",
    title: "Longitudinal data are not available in PDataViewer",
  },
  {
    longitudinalDataAvailable: null,
    availableVariables: ["Age"],
    label: "Unknown",
    title: "Longitudinal data availability could not be determined.",
  },
  {
    longitudinalDataAvailable: true,
    availableVariables: [],
    label: "Not available",
    title: "No longitudinal data match the selected variables.",
  },
])(
  "displays longitudinal availability as $label",
  ({ longitudinalDataAvailable, availableVariables, label, title }) => {
    render(
      <LongitudinalAction
        row={{
          ...row,
          longitudinalDataAvailable,
          availableVariables,
        }}
      />,
    );

    expect(screen.getByText(label)).toHaveAttribute("title", title);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  },
);

it("renders a safe external data access link", () => {
  render(<DataAccessAction row={row} />);

  const link = screen.getByRole("link", {
    name: /Apply for access to Study A/,
  });

  expect(link).toHaveAttribute("href", "https://example.test/study-a");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("displays consortium access instead of an external link", () => {
  render(
    <DataAccessAction row={{ ...row, accessLink: "Shared by consortium" }} />,
  );

  expect(screen.getByText("Consortium access")).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

it.each([null, "javascript:alert(1)"])(
  "handles missing or unsafe data access links: %s",
  (accessLink) => {
    render(<DataAccessAction row={{ ...row, accessLink }} />);

    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  },
);
