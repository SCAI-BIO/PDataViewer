// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";

import {
  mockChordData,
  mockModalities,
  TEST_API_URL,
} from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import type { ChordDiagramData } from "../types";
import { useMappings } from "./useMappings";

const CHORD_URL = `${TEST_API_URL}/visualization/chords/`;

function setup(route = "/mappings") {
  const { wrapper } = createTestWrapper({ route });

  return renderHook(useMappings, { wrapper });
}

function createMultiPageGraph(): ChordDiagramData {
  const links = Array.from({ length: 41 }, (_, index) => ({
    source: { name: `Source ${index}`, group: "Study A" },
    target: { name: `Target ${index}`, group: "Study B" },
  }));

  return {
    nodes: [
      ...links.flatMap(({ source, target }) => [source, target]),
      ...Array.from({ length: 40 }, (_, index) => ({
        name: `Isolated ${index}`,
        group: "Study C",
      })),
    ],
    links,
  };
}

it("loads modalities and retrieves mappings only after selection", async () => {
  const { result } = setup();

  await waitFor(() => {
    expect(result.current.modalities).toEqual(mockModalities);
    expect(result.current.cohortColors).toEqual({
      "Study A": "#2563eb",
      "Study B": "#059669",
    });
  });

  expect(result.current.selectedModality).toBe("");
  expect(result.current.chordQuery.fetchStatus).toBe("idle");
  expect(result.current.hasMappings).toBe(false);
  expect(result.current.currentChunk).toBeNull();

  act(() => result.current.selectModality(" Demographics "));

  expect(result.current.selectedModality).toBe("Demographics");
  expect(result.current.isLoadingMappings).toBe(true);

  await waitFor(() => {
    expect(result.current.hasMappings).toBe(true);
    expect(result.current.isFetchingMappings).toBe(false);
  });

  expect(result.current.currentChunk?.nodes).toMatchObject(mockChordData.nodes);
  expect(result.current.currentChunk?.links).toHaveLength(1);
  expect(result.current.currentPage).toBe(1);
  expect(result.current.totalPages).toBe(1);

  act(() => result.current.selectModality("Clinical"));

  await waitFor(() => {
    expect(result.current.chordQuery.isSuccess).toBe(true);
  });

  expect(result.current.hasMappings).toBe(false);
  expect(result.current.totalPages).toBe(0);
  expect(result.current.currentPage).toBe(0);
  expect(result.current.currentChunk).toBeNull();
});

it("filters isolated nodes and manages pagination", async () => {
  const graph = createMultiPageGraph();

  server.use(http.get(CHORD_URL, () => HttpResponse.json(graph)));

  const { result } = setup();

  act(() => result.current.selectModality("Demographics"));

  await waitFor(() => {
    expect(result.current.totalPages).toBe(3);
  });

  expect(result.current.chunks.map((chunk) => chunk.nodes.length)).toEqual([
    40, 40, 2,
  ]);

  expect(result.current.chunks.map((chunk) => chunk.links.length)).toEqual([
    20, 20, 1,
  ]);

  expect(result.current.canGoPrevious).toBe(false);
  expect(result.current.canGoNext).toBe(true);

  act(() => result.current.goToPreviousPage());
  expect(result.current.currentPage).toBe(1);

  for (const index of [-1, 0.5, 3]) {
    act(() => result.current.goToPage(index));
    expect(result.current.currentPage).toBe(1);
  }

  act(() => result.current.goToNextPage());
  expect(result.current.currentPage).toBe(2);

  act(() => result.current.goToPreviousPage());
  expect(result.current.currentPage).toBe(1);

  act(() => result.current.goToPage(2));

  expect(result.current.currentPage).toBe(3);
  expect(result.current.currentChunk).toBe(result.current.chunks[2]);
  expect(result.current.canGoPrevious).toBe(true);
  expect(result.current.canGoNext).toBe(false);

  act(() => result.current.goToNextPage());
  expect(result.current.currentPage).toBe(3);

  act(() => result.current.selectModality(" Demographics "));
  expect(result.current.currentPage).toBe(3);

  // Changing the modality resets pagination.
  act(() => result.current.selectModality("Clinical"));

  await waitFor(() => {
    expect(result.current.totalPages).toBe(3);
    expect(result.current.currentPage).toBe(1);
  });

  act(() => result.current.goToPage(2));

  // A refresh may return fewer diagram pages.
  server.use(http.get(CHORD_URL, () => HttpResponse.json(mockChordData)));

  await act(async () => {
    await result.current.chordQuery.refetch();
  });

  await waitFor(() => {
    expect(result.current.totalPages).toBe(1);
    expect(result.current.currentPage).toBe(1);
  });

  expect(result.current.canGoNext).toBe(false);
  expect(result.current.canGoPrevious).toBe(false);
});

it("provides fallback data when initial queries fail", async () => {
  server.use(
    http.get(`${TEST_API_URL}/cdm/modalities`, () => HttpResponse.error()),
    http.get(`${TEST_API_URL}/cohorts/metadata`, () => HttpResponse.error()),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.modalitiesQuery.isError).toBe(true);
    expect(result.current.metadataQuery.isError).toBe(true);
  });

  expect(result.current.modalities).toEqual([]);
  expect(result.current.cohortColors).toEqual({});
  expect(result.current.isLoadingModalities).toBe(false);
});

it("recovers from a failed mapping request", async () => {
  server.use(
    http.get(CHORD_URL, () =>
      HttpResponse.json({ detail: "Mappings unavailable" }, { status: 503 }),
    ),
  );

  const { result } = setup();

  act(() => result.current.selectModality("Demographics"));

  await waitFor(() => {
    expect(result.current.chordQuery.isError).toBe(true);
  });

  expect(result.current.chordQuery.error?.message).toBe("Mappings unavailable");
  expect(result.current.hasMappings).toBe(false);

  server.use(http.get(CHORD_URL, () => HttpResponse.json(mockChordData)));

  await act(async () => {
    await result.current.chordQuery.refetch();
  });

  await waitFor(() => {
    expect(result.current.chordQuery.isSuccess).toBe(true);
    expect(result.current.hasMappings).toBe(true);
  });
});

it.each([
  ["0", 1],
  ["1.5", 1],
  ["2abc", 1],
  ["2", 2],
  ["999", 3],
] as const)(
  "restores a valid diagram page for page=%s",
  async (page, expected) => {
    server.use(
      http.get(CHORD_URL, () => HttpResponse.json(createMultiPageGraph())),
    );
    const { result } = setup(`/mappings?modality=Demographics&page=${page}`);
    await waitFor(() => expect(result.current.currentPage).toBe(expected));
  },
);

it("ignores an unknown modality in a link", async () => {
  const { result } = setup("/mappings?modality=Removed&page=2");
  await waitFor(() =>
    expect(result.current.modalities).toEqual(mockModalities),
  );
  expect(result.current.selectedModality).toBe("");
  expect(result.current.chordQuery.isEnabled).toBe(false);
});
