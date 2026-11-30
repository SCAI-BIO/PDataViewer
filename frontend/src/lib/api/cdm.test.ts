import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import { fetchModalities, fetchVariables } from "./cdm";
import { ApiError } from "./client";

describe.each([
  {
    name: "fetchVariables",
    fetchData: fetchVariables,
    path: "/cdm/variables",
    expected: ["Age", "Motor score"],
    alternative: ["UPDRS III - Total Score", "Age", "α-synuclein"],
  },
  {
    name: "fetchModalities",
    fetchData: fetchModalities,
    path: "/cdm/modalities",
    expected: ["Clinical", "Demographics"],
    alternative: ["Neuroimaging", "Clinical Assessments", "Demographics"],
  },
])("$name", ({ fetchData, path, expected, alternative }) => {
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

  it("preserves the values and ordering returned by the backend", async () => {
    server.use(
      http.get(`${TEST_API_URL}${path}`, () => {
        return HttpResponse.json(alternative);
      }),
    );

    await expect(fetchData()).resolves.toEqual(alternative);
  });

  it("handles empty datasets", async () => {
    server.use(
      http.get(`${TEST_API_URL}${path}`, () => {
        return HttpResponse.json([]);
      }),
    );

    await expect(fetchData()).resolves.toEqual([]);
  });

  it("propagates API errors", async () => {
    server.use(
      http.get(`${TEST_API_URL}${path}`, () => {
        return HttpResponse.json(
          { detail: "CDM data unavailable" },
          { status: 503 },
        );
      }),
    );

    const request = fetchData();

    await expect(request).rejects.toBeInstanceOf(ApiError);

    await expect(request).rejects.toMatchObject({
      name: "ApiError",
      status: 503,
      message: "CDM data unavailable",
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
