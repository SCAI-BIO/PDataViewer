import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { mockChordData, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import { fetchChordDiagram } from "./api";

it("retrieves chord data with an encoded modality and abort signal", async () => {
  const controller = new AbortController();
  const fetch = vi.spyOn(globalThis, "fetch");

  server.use(
    http.get(`${TEST_API_URL}/visualization/chords/`, () =>
      HttpResponse.json(mockChordData),
    ),
  );

  await expect(
    fetchChordDiagram("Clinical & Imaging", controller.signal),
  ).resolves.toEqual(mockChordData);

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/visualization/chords/?modality=Clinical+%26+Imaging`,
    expect.objectContaining({
      method: "GET",
      signal: controller.signal,
    }),
  );
});

it("preserves empty chord diagrams", async () => {
  await expect(fetchChordDiagram("Unknown modality")).resolves.toEqual({
    nodes: [],
    links: [],
  });
});
