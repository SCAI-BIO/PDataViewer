// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { expect, it } from "vitest";

import {
  mockMetadata,
  mockRankings,
  mockVariables,
} from "@/test/mocks/handlers";

import { prepareRankingRows } from "../utils/ranking";
import { RankingCard } from "./RankingCard";

const [studyA, studyB] = prepareRankingRows(
  mockRankings,
  mockMetadata,
  mockVariables,
);

it("renders a fully matched cohort and its available actions", () => {
  render(
    <MemoryRouter>
      <RankingCard row={studyA} />
    </MemoryRouter>,
  );

  expect(screen.getByRole("heading", { name: "Study A" })).toBeInTheDocument();

  expect(screen.getByLabelText("Rank 1")).toHaveTextContent("1");
  expect(screen.getByText("2/2 (100.0%)")).toBeInTheDocument();

  expect(screen.getByText("All selected variables found")).toBeInTheDocument();

  expect(screen.queryByText("Missing variables")).not.toBeInTheDocument();

  expect(
    screen.getByRole("link", {
      name: /View longitudinal measurement availability for Study A/,
    }),
  ).toBeInTheDocument();

  expect(
    screen.getByRole("link", { name: /Apply for access to Study A/ }),
  ).toBeInTheDocument();
});

it("renders a partially matched cohort with expandable missing variables", async () => {
  const user = userEvent.setup();

  render(
    <MemoryRouter>
      <RankingCard row={studyB} />
    </MemoryRouter>,
  );

  expect(screen.getByRole("heading", { name: "Study B" })).toBeInTheDocument();

  expect(screen.getByLabelText("Rank 2")).toHaveTextContent("2");
  expect(screen.getByText("1/2 (50.0%)")).toBeInTheDocument();

  const summary = screen.getByText("Missing variables");
  const details = summary.closest("details");

  expect(details).not.toHaveAttribute("open");

  await user.click(summary);

  expect(details).toHaveAttribute("open");
  expect(screen.getByText("Motor score")).toBeVisible();

  await user.click(summary);

  expect(details).not.toHaveAttribute("open");

  expect(
    screen.getByRole("link", {
      name: /View longitudinal measurement availability for Study B/,
    }),
  ).toHaveAttribute("href", "/plot-longitudinal?cohort=Study+B&variables=Age");
});

it("renders ranking information without cohort metadata", () => {
  const [row] = prepareRankingRows([mockRankings[0]], {}, mockVariables);

  render(<RankingCard row={row} />);

  expect(screen.getByRole("heading", { name: "Study A" })).toBeInTheDocument();

  expect(screen.getByText("2/2 (100.0%)")).toBeInTheDocument();
  expect(screen.getByText("Unknown")).toBeInTheDocument();
  expect(screen.getByText("Not available")).toBeInTheDocument();

  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});
