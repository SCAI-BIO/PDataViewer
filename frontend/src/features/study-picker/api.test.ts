import { expect, it, vi } from "vitest";

import {
  mockRankings,
  mockVariables,
  TEST_API_URL,
} from "@/test/mocks/handlers";

import { fetchStudyPickerVariables, rankCohorts } from "./api";

it("retrieves available variables and forwards the abort signal", async () => {
  const controller = new AbortController();
  const fetch = vi.spyOn(globalThis, "fetch");

  await expect(fetchStudyPickerVariables(controller.signal)).resolves.toEqual(
    mockVariables,
  );

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/study-picker/variables`,
    expect.objectContaining({
      method: "GET",
      signal: controller.signal,
    }),
  );
});

it("normalizes selected variables before requesting rankings", async () => {
  const controller = new AbortController();
  const fetch = vi.spyOn(globalThis, "fetch");

  const variables = [" Age ", "Motor score", "Age", "", "   ", " Motor score "];

  await expect(rankCohorts(variables, controller.signal)).resolves.toEqual(
    mockRankings,
  );

  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    `${TEST_API_URL}/study-picker/rank`,
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify(["Age", "Motor score"]),
      signal: controller.signal,
    }),
  );
});

it.each([{ variables: [] }, { variables: ["", " ", "\t", "\n"] }])(
  "rejects empty selections: $variables",
  ({ variables }) => {
    const fetch = vi.spyOn(globalThis, "fetch");

    expect(() => rankCohorts(variables)).toThrow(
      "Select at least one variable to rank cohorts.",
    );

    expect(fetch).not.toHaveBeenCalled();
  },
);
