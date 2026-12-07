// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, onTestFinished, vi } from "vitest";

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
    {
      source: mockChordData.nodes[0],
      target: { name: "Baseline age", group: "Study C" },
    },
    {
      source: { name: "Motor score", group: "Study A" },
      target: mockChordData.nodes[1],
    },
  ],
}).chunks;

function getHighlightedRibbons(figure: HTMLElement) {
  return [
    ...figure.querySelectorAll('.mapping-ribbons path[fill="#000000"]'),
  ].map((path) => path.textContent);
}

function createStarChunk(manyCohorts: boolean) {
  const leaves = Array.from({ length: 20 }, (_, index) => ({
    name: `Variable ${index + 1}`,
    group: manyCohorts
      ? `Cohort ${index + 1}`
      : index === 19
        ? "Study C"
        : "Study B",
  }));

  const hub = { name: "Hub variable", group: "Study A" };
  const [prepared] = prepareChordData({
    nodes: [hub, ...leaves],
    links: leaves.map((node) => ({
      source: hub,
      target: node,
    })),
  }).chunks;

  return prepared;
}

/**
 * Measure the angular spans of D3-generated circular arcs.
 *
 * Cohort bands expose an outer arc after M.
 * Ribbons expose two endpoint arcs after M and Q.
 */
function getArcSpans(path: Element): number[] {
  const geometry = path.getAttribute("d") ?? "";

  return Array.from(
    geometry.matchAll(/[MQ]([^A-Z]+)A([^A-Z]+)/g),
    ([, start, end]) => {
      const [startX, startY] = start.split(",").slice(-2).map(Number);
      const [endX, endY] = end.split(",").slice(-2).map(Number);
      const startAngle = Math.atan2(startY, startX);
      const endAngle = Math.atan2(endY, endX);
      const span = (endAngle - startAngle + 2 * Math.PI) % (2 * Math.PI);
      return (span * 180) / Math.PI;
    },
  );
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

const padDegrees = (0.06 * 180) / Math.PI;

it.each([
  {
    label: "an undersized cohort",
    manyCohorts: false,
    cohortCount: 3,
    expectedMinimum: 20,
  },
  {
    label: "many competing cohorts",
    manyCohorts: true,
    cohortCount: 21,
    expectedMinimum: ((360 - 21 * padDegrees) * 0.85) / 21,
  },
])(
  "preserves cohort geometry and genuine ribbon widths for $label",
  ({ manyCohorts, cohortCount, expectedMinimum }) => {
    const prepared = createStarChunk(manyCohorts);

    render(<ChordDiagram chunk={prepared} />);

    const figure = screen.getByRole("figure");

    const bands = [...figure.querySelectorAll(".group-highlight > path")];

    const ribbons = [...figure.querySelectorAll(".mapping-ribbons > path")];

    expect(bands).toHaveLength(cohortCount);
    expect(ribbons).toHaveLength(20);

    const bandSpans = bands.flatMap(getArcSpans);

    expect(bandSpans).toHaveLength(cohortCount);

    expect(Math.min(...bandSpans)).toBeCloseTo(expectedMinimum, 2);

    expect(bandSpans.reduce((total, span) => total + span, 0)).toBeCloseTo(
      360 - cohortCount * padDegrees,
      1,
    );

    const ribbonSpans = ribbons.flatMap(getArcSpans);

    // Every ribbon has two genuine endpoints.
    expect(ribbonSpans).toHaveLength(40);

    const smallestRibbon = Math.min(...ribbonSpans);
    const largestRibbon = Math.max(...ribbonSpans);

    expect(smallestRibbon).toBeGreaterThan(0);

    // All connections have equal weight, even after
    // redistributing angular space between cohorts.
    expect(largestRibbon).toBeCloseTo(smallestRibbon, 2);

    // Reserved cohort space must not widen mapping ribbons.
    expect(largestRibbon).toBeLessThan(Math.min(...bandSpans));
  },
);

it("resolves reverse-direction mappings and preserves selection during hover", async () => {
  const user = userEvent.setup();

  render(<ChordDiagram chunk={chunk} />);

  const figure = screen.getByRole("figure");

  const enrollmentAge = within(figure).getByText("Enrollment age", {
    selector: "text",
  });

  const baselineAge = within(figure).getByText("Baseline age", {
    selector: "text",
  });

  await user.click(enrollmentAge);
  await user.unhover(enrollmentAge);

  const panel = screen.getByRole("complementary", {
    name: "Mappings for Enrollment age (Study B)",
  });

  expect(within(panel).getByText("2 mapped variables")).toBeInTheDocument();
  expect(within(panel).getByText("Age")).toBeInTheDocument();
  expect(within(panel).getByText("Motor score")).toBeInTheDocument();

  const selectedRibbons = getHighlightedRibbons(figure);

  expect(selectedRibbons).toHaveLength(2);

  await user.hover(baselineAge);

  expect(getHighlightedRibbons(figure)).toEqual([
    expect.stringContaining("Baseline age"),
  ]);

  // Hover changes highlighting without replacing the selection.
  expect(panel).toBeInTheDocument();

  await user.unhover(baselineAge);

  expect(getHighlightedRibbons(figure)).toEqual(selectedRibbons);
});

it.each([
  {
    label: "valid bounds",
    width: 640,
    height: 560,
    expectedViewBox: "-344 -304 688 608",
  },
  {
    label: "zero-width bounds",
    width: 0,
    height: 560,
    expectedViewBox: "-450 -450 900 900",
  },
  {
    label: "zero-height bounds",
    width: 640,
    height: 0,
    expectedViewBox: "-450 -450 900 900",
  },
])(
  "calculates the SVG viewBox for $label",
  ({ width, height, expectedViewBox }) => {
    const prototype = Reflect.getPrototypeOf(
      document.createElementNS("http://www.w3.org/2000/svg", "g"),
    );

    if (!prototype) {
      throw new Error("SVG group prototype not available");
    }

    const descriptor = Object.getOwnPropertyDescriptor(prototype, "getBBox");

    const getBBox = vi.fn<SVGGraphicsElement["getBBox"]>(
      () => new DOMRect(-320, -280, width, height),
    );

    Object.defineProperty(prototype, "getBBox", {
      configurable: true,
      value: getBBox,
    });

    onTestFinished(() => {
      if (descriptor) {
        Object.defineProperty(prototype, "getBBox", descriptor);
      } else {
        Reflect.deleteProperty(prototype, "getBBox");
      }
    });

    render(<ChordDiagram chunk={chunk} />);

    const svg = screen.getByRole("figure").querySelector("svg");

    expect(getBBox).toHaveBeenCalledTimes(1);
    expect(svg).toHaveAttribute("viewBox", expectedViewBox);
  },
);
