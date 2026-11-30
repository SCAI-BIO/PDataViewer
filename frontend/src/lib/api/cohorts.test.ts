import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { mockCohorts, mockMetadata, TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import { ApiError } from "./client";
import { fetchCohorts, fetchMetadata, type Metadata } from "./cohorts";

describe.each([
  {
    name: "fetchCohorts",
    fetchData: fetchCohorts,
    path: "/cohorts/",
    expected: mockCohorts,
    emptyResponse: [],
  },
  {
    name: "fetchMetadata",
    fetchData: fetchMetadata,
    path: "/cohorts/metadata",
    expected: mockMetadata,
    emptyResponse: {},
  },
])("$name", ({ fetchData, path, expected, emptyResponse }) => {
  it("retrieves data from the correct endpoint", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");

    await expect(fetchData()).resolves.toEqual(expected);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}${path}`,
      expect.objectContaining({
        method: "GET",
      }),
    );
  });

  it("handles empty datasets", async () => {
    server.use(
      http.get(`${TEST_API_URL}${path}`, () => {
        return HttpResponse.json(emptyResponse);
      }),
    );

    await expect(fetchData()).resolves.toEqual(emptyResponse);
  });

  it("propagates API errors", async () => {
    server.use(
      http.get(`${TEST_API_URL}${path}`, () => {
        return HttpResponse.json(
          { detail: "Cohort data unavailable" },
          { status: 503 },
        );
      }),
    );

    const request = fetchData();

    await expect(request).rejects.toBeInstanceOf(ApiError);

    await expect(request).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      message: "Cohort data unavailable",
    });
  });

  it("forwards the abort signal", async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch");

    await expect(fetchData(controller.signal)).resolves.toEqual(expected);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      `${TEST_API_URL}${path}`,
      expect.objectContaining({
        method: "GET",
        signal: controller.signal,
      }),
    );
  });
});

describe("fetchCohorts response handling", () => {
  it("preserves cohort names and backend ordering", async () => {
    const cohorts = [
      "Study B",
      "Study A",
      "Study (Extended)",
      "München & Partners",
    ];

    server.use(
      http.get(`${TEST_API_URL}/cohorts/`, () => {
        return HttpResponse.json(cohorts);
      }),
    );

    await expect(fetchCohorts()).resolves.toEqual(cohorts);
  });
});

describe("fetchMetadata response handling", () => {
  it("preserves metadata indexed by cohort name", async () => {
    const metadata = await fetchMetadata();

    expect(Object.keys(metadata).toSorted()).toEqual(["Study A", "Study B"]);

    expect(metadata["Study A"]).toEqual(mockMetadata["Study A"]);

    expect(metadata["Study B"]).toEqual(mockMetadata["Study B"]);
  });

  it("preserves nullable metadata fields", async () => {
    const metadata = {
      "Incomplete study": {
        participants: null,
        controlParticipants: null,
        prodromalParticipants: null,
        pdParticipants: null,
        longitudinalParticipants: null,
        longitudinalDataAvailable: false,
        followUpInterval: null,
        location: null,
        doi: null,
        link: null,
        color: "#123456",
      },
    } satisfies Metadata;

    server.use(
      http.get(`${TEST_API_URL}/cohorts/metadata`, () => {
        return HttpResponse.json(metadata);
      }),
    );

    await expect(fetchMetadata()).resolves.toEqual(metadata);
  });

  it("preserves zero participant counts", async () => {
    const metadata = {
      "Empty study": {
        participants: 0,
        controlParticipants: 0,
        prodromalParticipants: 0,
        pdParticipants: 0,
        longitudinalParticipants: 0,
        longitudinalDataAvailable: false,
        followUpInterval: null,
        location: "Germany",
        doi: null,
        link: null,
        color: "#654321",
      },
    } satisfies Metadata;

    server.use(
      http.get(`${TEST_API_URL}/cohorts/metadata`, () => {
        return HttpResponse.json(metadata);
      }),
    );

    await expect(fetchMetadata()).resolves.toEqual(metadata);
  });

  it("preserves metadata for cohort names containing special characters", async () => {
    const metadata = {
      "Study A & B (München)": {
        ...mockMetadata["Study A"],
      },
      "Study / Extended": {
        ...mockMetadata["Study B"],
      },
    } satisfies Metadata;

    server.use(
      http.get(`${TEST_API_URL}/cohorts/metadata`, () => {
        return HttpResponse.json(metadata);
      }),
    );

    await expect(fetchMetadata()).resolves.toEqual(metadata);
  });

  it("preserves longitudinal availability independently of participant counts", async () => {
    const metadata = {
      "Study A": {
        ...mockMetadata["Study A"],
        longitudinalParticipants: null,
        longitudinalDataAvailable: true,
      },
      "Study B": {
        ...mockMetadata["Study B"],
        longitudinalParticipants: 40,
        longitudinalDataAvailable: false,
      },
    } satisfies Metadata;

    server.use(
      http.get(`${TEST_API_URL}/cohorts/metadata`, () => {
        return HttpResponse.json(metadata);
      }),
    );

    const result = await fetchMetadata();

    expect(result).toEqual(metadata);

    expect(result["Study A"].longitudinalDataAvailable).toBe(true);
    expect(result["Study B"].longitudinalDataAvailable).toBe(false);
  });
});
