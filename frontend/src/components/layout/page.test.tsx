// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { PageHeader, PageLayout, PageSection } from "./page";

it("renders an accessible page structure", () => {
  render(
    <PageLayout className="custom-layout">
      <PageHeader title="Biomarkers">
        Compare biomarker measurements across cohorts.
      </PageHeader>

      <PageSection id="selection" title="Select a biomarker">
        <button type="button">Select</button>
      </PageSection>
    </PageLayout>,
  );

  const main = screen.getByRole("main");

  expect(main).toHaveClass("custom-layout");

  expect(
    within(main).getByRole("heading", {
      level: 1,
      name: "Biomarkers",
    }),
  ).toBeInTheDocument();

  expect(main).toHaveTextContent(
    "Compare biomarker measurements across cohorts.",
  );

  const section = within(main).getByRole("region", {
    name: "Select a biomarker",
  });

  expect(within(section).getByRole("heading", { level: 2 })).toHaveAttribute(
    "id",
    "selection",
  );

  expect(
    within(section).getByRole("button", { name: "Select" }),
  ).toBeInTheDocument();

  expect(section).toHaveClass("max-w-2xl");
});

it.each([
  { width: "form", expected: "max-w-2xl" },
  { width: "full", expected: "max-w-7xl" },
] as const)("supports the $width section width", ({ width, expected }) => {
  render(
    <PageSection
      id="results"
      title="Results"
      width={width}
      description={
        <>
          Compare <strong>selected cohorts</strong>.
        </>
      }
      className="custom-section"
    >
      Measurement results
    </PageSection>,
  );

  const section = screen.getByRole("region", {
    name: "Results",
  });

  expect(section).toHaveClass(expected, "custom-section");
  expect(section).toHaveTextContent("Compare selected cohorts.");
  expect(section).toHaveTextContent("Measurement results");
});
