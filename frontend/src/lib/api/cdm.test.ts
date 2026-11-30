import { describe, expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";

import { fetchModalities, fetchVariables } from "./cdm";

describe.each([
  {
    fetchData: fetchVariables,
    path: "/cdm/variables",
    expected: ["Age", "Motor score"],
  },
  {
    fetchData: fetchModalities,
    path: "/cdm/modalities",
    expected: ["Clinical", "Demographics"],
  },
])("$path", ({ fetchData, path, expected }) => {
  it("retrieves data and forwards the abort signal", async () => {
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
