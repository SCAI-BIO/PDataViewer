// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";

import { mockChordData } from "@/test/mocks/handlers";

import { prepareChordData } from "../utils/chord-data";
import { ChordDiagram } from "./ChordDiagram";

const [chunk] = prepareChordData({
  nodes: [
    ...mockChordData.nodes,
    { name: "Motor score", group: "Study A" },
    { name: "Baseline age", group: "Study C" },
  ],
  links: [
    ...mockChordData.links,
    { source: "Age", target: "Baseline age" },
    { source: "Motor score", target: "Enrollment age" },
  ],
}).chunks;

function getHighlightedRibbons(figure: HTMLElement) {
  return [
    ...figure.querySelectorAll('.mapping-ribbons path[fill="#000000"]'),
  ].map((path) => path.textContent);
}

it("renders cohort bands, variable labels and resolved mapping ribbons", () => {
  render(
    <ChordDiagram
      chunk={chunk}
      title="Demographics variable mappings"
      colors={{ "Study A": "#123456" }}
    />,
  );

  const figure = screen.getByRole("figure");
  const svg = figure.querySelector("svg");

  expect(svg).toHaveAccessibleName("Demographics variable mappings");

  expect(svg).toHaveAccessibleDescription(
    /Chord diagram displaying semantic variable mappings/,
  );

  const bands = [...figure.querySelectorAll(".group-highlight > path")];

  expect(
    bands.map((band) => ({
      cohort: band.textContent,
      color: band.getAttribute("fill"),
    })),
  ).toEqual([
    { cohort: "Study A", color: "#123456" },
    { cohort: "Study B", color: "#cccccc" },
    { cohort: "Study C", color: "#cccccc" },
  ]);

  const ribbons = [...figure.querySelectorAll(".mapping-ribbons > path")];

  expect(ribbons).toHaveLength(3);

  expect(ribbons.map((path) => path.getAttribute("fill"))).toEqual([
    "#0066cc",
    "#0066cc",
    "#0066cc",
  ]);

  expect(ribbons.every((path) => Boolean(path.getAttribute("d")))).toBe(true);

  expect(
    [...figure.querySelectorAll(".variable-labels > text")].map(
      (label) => label.textContent,
    ),
  ).toEqual(["Age", "Motor score", "Enrollment age", "Baseline age"]);

  expect(screen.getByText("Browse variables (4)")).toBeInTheDocument();
});

it("highlights connected ribbons on hover without selecting a variable", async () => {
  const user = userEvent.setup();

  render(<ChordDiagram chunk={chunk} />);

  const figure = screen.getByRole("figure");

  const age = within(figure).getByText("Age", {
    selector: "text",
  });

  await user.hover(age);

  expect(age).toHaveAttribute("font-weight", "700");

  expect(getHighlightedRibbons(figure)).toHaveLength(2);

  expect(getHighlightedRibbons(figure)).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Enrollment age"),
      expect.stringContaining("Baseline age"),
    ]),
  );

  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

  await user.unhover(age);

  expect(age).toHaveAttribute("font-weight", "400");
  expect(getHighlightedRibbons(figure)).toEqual([]);
});

it("selects variables through the SVG and preserves highlighting after hover ends", async () => {
  const user = userEvent.setup();

  render(<ChordDiagram chunk={chunk} />);

  const figure = screen.getByRole("figure");

  const age = within(figure).getByText("Age", {
    selector: "text",
  });

  await user.pointer({
    keys: "[MouseRight]",
    target: age,
  });

  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

  await user.click(age);
  await user.unhover(age);

  const panel = screen.getByRole("complementary", {
    name: "Mappings for Age (Study A)",
  });

  expect(within(panel).getByText("2 mapped variables")).toBeInTheDocument();

  expect(within(panel).getByText("Enrollment age")).toBeInTheDocument();

  expect(within(panel).getByText("Baseline age")).toBeInTheDocument();

  expect(getHighlightedRibbons(figure)).toHaveLength(2);

  await user.click(age);
  await user.unhover(age);

  expect(panel).not.toBeInTheDocument();
  expect(getHighlightedRibbons(figure)).toEqual([]);
});

it("supports keyboard selection and closing the mapping details panel", async () => {
  const user = userEvent.setup();

  render(<ChordDiagram chunk={chunk} />);

  await user.click(screen.getByText("Browse variables (4)"));

  const variable = screen.getByRole("button", {
    name: /^Motor score\s*Study A$/,
  });

  expect(variable).toHaveAttribute("aria-pressed", "false");

  variable.focus();
  await user.keyboard("{Enter}");

  expect(variable).toHaveAttribute("aria-pressed", "true");

  const panel = screen.getByRole("complementary", {
    name: "Mappings for Motor score (Study A)",
  });

  expect(within(panel).getByText("1 mapped variable")).toBeInTheDocument();

  expect(within(panel).getByText("Enrollment age")).toBeInTheDocument();

  expect(within(panel).getAllByRole("listitem")).toHaveLength(1);

  await user.click(within(panel).getByRole("button", { name: "Close" }));

  expect(panel).not.toBeInTheDocument();
  expect(variable).toHaveAttribute("aria-pressed", "false");

  expect(getHighlightedRibbons(screen.getByRole("figure"))).toEqual([]);
});

it.each([
  {
    label: "empty diagram",
    data: { nodes: [], links: [] },
  },
  {
    label: "unconnected variables",
    data: { nodes: chunk.nodes, links: [] },
  },
])("renders an empty state for $label", ({ data }) => {
  render(<ChordDiagram chunk={data} />);

  expect(screen.getByText("No mappings available")).toBeInTheDocument();

  expect(screen.queryByRole("figure")).not.toBeInTheDocument();

  expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
});
