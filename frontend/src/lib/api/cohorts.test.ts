import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import { mockCohorts, mockMetadata, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import { fetchCohorts, fetchMetadata, type Metadata } from "./cohorts";

const metadata = {
  ...mockMetadata,
  "Study B": {
    ...mockMetadata["Study B"],
    participants: null,
    controlParticipants: 0,
    longitudinalParticipants: null,
    longitudinalDataAvailable: true,
  },
} satisfies Metadata;

it.each([
  {
    fetchData: fetchCohorts,
    path: "/cohorts/",
    expected: mockCohorts,
  },
  {
    fetchData: fetchMetadata,
    path: "/cohorts/metadata",
    expected: metadata,
  },
])(
  "retrieves $path and forwards the abort signal",
  async ({ fetchData, path, expected }) => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch");

    server.use(
      http.get(`${TEST_API_URL}${path}`, () => HttpResponse.json(expected)),
    );

    await expect(fetchData(controller.signal)).resolves.toEqual(expected);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}${path}`,
      expect.objectContaining({
        method: "GET",
        signal: controller.signal,
      }),
    );
  },
);
