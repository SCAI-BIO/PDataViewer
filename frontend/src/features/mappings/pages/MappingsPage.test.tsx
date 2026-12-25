// @vitest-environment jsdom

import { act, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import type { ComponentProps } from "react";
import { expect, it, vi } from "vitest";

import { cdmQueries } from "@/lib/queries/cdm";
import { mockChordData, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import type { ChordDiagram } from "../components/ChordDiagram";
import { mappingsQueries } from "../queries";
import type { ChordDiagramData } from "../types";
import { MappingsPage } from "./MappingsPage";

function MockChordDiagram({
  chunk,
  colors,
  title,
}: ComponentProps<typeof ChordDiagram>) {
  return (
    <section aria-label="Chord diagram">
      <h3>{title}</h3>
      <p>{chunk.links.length} connections</p>

      <ul>
        {chunk.nodes.map((node) => (
          <li key={node.id} data-color={colors?.[node.group]}>
            {node.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

vi.mock("../components/ChordDiagram", () => ({
  ChordDiagram: MockChordDiagram,
}));

const MODALITIES_URL = `${TEST_API_URL}/cdm/modalities`;
const CHORD_URL = `${TEST_API_URL}/visualization/chords/`;

type TestUser = ReturnType<typeof renderWithProviders>["user"];

function setup() {
  return renderWithProviders(<MappingsPage />, { route: "/mappings" });
}

function failRequest(url: string) {
  server.use(
    http.get(url, () =>
      HttpResponse.json({ detail: "Service unavailable" }, { status: 503 }),
    ),
  );
}

async function selectModality(user: TestUser, modality = "Demographics") {
  await user.click(await screen.findByRole("button", { name: modality }));
}

function findDiagram() {
  return screen.findByRole("region", { name: "Chord diagram" });
}

function createMultiPageGraph(): ChordDiagramData {
  const links = Array.from({ length: 21 }, (_, index) => ({
    source: {
      name: `Source ${String(index).padStart(2, "0")}`,
      group: "Study A",
    },
    target: {
      name: `Target ${String(index).padStart(2, "0")}`,
      group: "Study B",
    },
  }));

  return {
    nodes: links.flatMap(({ source, target }) => [source, target]),
    links,
  };
}

it("loads modalities and visualizes mappings after selection", async () => {
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.get(CHORD_URL, async () => {
      await pending;
      return HttpResponse.json(mockChordData);
    }),
  );

  const { user } = setup();

  try {
    expect(
      screen.getByRole("heading", {
        name: "Variable Mappings",
        level: 1,
      }),
    ).toBeInTheDocument();

    const link = screen.getByRole("link", {
      name: /View mapping schema/,
    });

    expect(link).toHaveAttribute("href", "https://zenodo.org/records/10218362");

    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");

    expect(screen.getByText("Loading modalities...")).toBeInTheDocument();

    const selector = await screen.findByRole("group", {
      name: "Select a mapping modality",
    });

    expect(
      within(selector).queryByRole("button", { pressed: true }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole("region", { name: "Chord diagram" }),
    ).not.toBeInTheDocument();

    await selectModality(user);

    expect(
      screen.getByRole("button", {
        name: "Demographics",
        pressed: true,
      }),
    ).toBeInTheDocument();

    expect(
      await screen.findByText("Loading variable mappings..."),
    ).toBeInTheDocument();
  } finally {
    release();
  }

  const diagram = await findDiagram();

  expect(
    within(diagram).getByRole("heading", {
      name: "Demographics variable mappings",
    }),
  ).toBeInTheDocument();

  expect(within(diagram).getByText("1 connections")).toBeInTheDocument();

  expect(within(diagram).getByText("Enrollment age")).toBeInTheDocument();

  await waitFor(() => {
    expect(within(diagram).getByText("Age")).toHaveAttribute(
      "data-color",
      "#2563eb",
    );
  });

  expect(
    screen.queryByRole("navigation", {
      name: "Mapping diagram pagination",
    }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await selectModality(user, "Clinical");

  expect(await screen.findByText("No mappings available")).toBeInTheDocument();

  expect(
    screen.queryByRole("region", { name: "Chord diagram" }),
  ).not.toBeInTheDocument();
});

it("navigates between diagram pages and resets pagination on modality changes", async () => {
  const graph = createMultiPageGraph();

  server.use(
    http.get(CHORD_URL, ({ request }) => {
      const modality = new URL(request.url).searchParams.get("modality");

      return HttpResponse.json(
        modality === "Demographics" ? graph : mockChordData,
      );
    }),
  );

  const { user } = setup();

  await selectModality(user);

  const firstDiagram = await findDiagram();

  const pagination = screen.getByRole("navigation", {
    name: "Mapping diagram pagination",
  });

  const previous = within(pagination).getByRole("button", {
    name: "Previous diagram",
  });

  const next = within(pagination).getByRole("button", {
    name: "Next diagram",
  });

  expect(within(pagination).getByText("Page 1 of 2")).toBeInTheDocument();
  expect(previous).toBeDisabled();
  expect(next).toBeEnabled();

  expect(within(firstDiagram).getByText("20 connections")).toBeInTheDocument();

  await user.click(next);

  expect(within(pagination).getByText("Page 2 of 2")).toBeInTheDocument();
  expect(previous).toBeEnabled();
  expect(next).toBeDisabled();

  const secondDiagram = await findDiagram();

  expect(within(secondDiagram).getByText("1 connections")).toBeInTheDocument();

  expect(within(secondDiagram).getByText("Source 20")).toBeInTheDocument();

  await user.click(previous);

  expect(within(pagination).getByText("Page 1 of 2")).toBeInTheDocument();

  await user.click(next);
  await selectModality(user, "Clinical");

  expect(
    await screen.findByRole("heading", {
      name: "Clinical variable mappings",
    }),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("navigation", {
      name: "Mapping diagram pagination",
    }),
  ).not.toBeInTheDocument();

  await selectModality(user);

  expect(await screen.findByText("Page 1 of 2")).toBeInTheDocument();

  const resetDiagram = await findDiagram();

  expect(within(resetDiagram).getByText("20 connections")).toBeInTheDocument();
});

it("recovers from an initial modality request failure", async () => {
  failRequest(MODALITIES_URL);

  const { user } = setup();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load available modalities. Service unavailable",
  );

  expect(
    screen.queryByRole("group", {
      name: "Select a mapping modality",
    }),
  ).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(
    await screen.findByRole("button", { name: "Demographics" }),
  ).toBeEnabled();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("recovers from an initial mapping request failure", async () => {
  failRequest(CHORD_URL);

  const { user } = setup();

  await selectModality(user);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load mappings for Demographics. Service unavailable",
  );

  expect(
    screen.queryByRole("region", { name: "Chord diagram" }),
  ).not.toBeInTheDocument();

  expect(screen.queryByText("No mappings available")).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(await findDiagram()).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("displays an empty state when no modalities are available", async () => {
  server.use(http.get(MODALITIES_URL, () => HttpResponse.json([])));

  setup();

  expect(
    await screen.findByText("No modalities available"),
  ).toBeInTheDocument();

  expect(
    screen.queryByRole("group", {
      name: "Select a mapping modality",
    }),
  ).not.toBeInTheDocument();

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("preserves available modalities when refreshing fails", async () => {
  const { user, queryClient } = setup();

  await selectModality(user);

  const diagram = await findDiagram();

  failRequest(MODALITIES_URL);

  await act(async () => {
    await queryClient.invalidateQueries({
      queryKey: cdmQueries.modalities().queryKey,
    });
  });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not refresh modalities. Previously loaded options remain available.",
  );

  expect(
    screen.getByRole("button", {
      name: "Demographics",
      pressed: true,
    }),
  ).toBeEnabled();

  expect(diagram).toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  expect(diagram).toBeInTheDocument();
});

it("preserves the current diagram during updates and failed refreshes", async () => {
  const { user, queryClient } = setup();

  await selectModality(user);

  const diagram = await findDiagram();

  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  server.use(
    http.get(CHORD_URL, async () => {
      await pending;

      return HttpResponse.json(
        { detail: "Mappings unavailable" },
        { status: 503 },
      );
    }),
  );

  try {
    act(() => {
      void queryClient.invalidateQueries({
        queryKey: mappingsQueries.chord("Demographics").queryKey,
      });
    });

    expect(await screen.findByText("Updating mappings...")).toBeInTheDocument();

    expect(diagram).toBeInTheDocument();
  } finally {
    release();
  }

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not refresh mappings for Demographics. Previously loaded results are still displayed.",
  );

  expect(diagram).toBeInTheDocument();

  expect(screen.queryByText("Updating mappings...")).not.toBeInTheDocument();

  server.resetHandlers();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  await waitFor(() => {
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  expect(diagram).toBeInTheDocument();
});

it("renders mappings without cohort metadata", async () => {
  failRequest(`${TEST_API_URL}/cohorts/metadata`);

  const { user } = setup();

  await selectModality(user);

  expect(
    await screen.findByText(
      "Cohort colors could not be loaded. Default visualization colors will be used.",
    ),
  ).toBeInTheDocument();

  const diagram = await findDiagram();

  expect(within(diagram).getByText("Age")).not.toHaveAttribute("data-color");

  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
