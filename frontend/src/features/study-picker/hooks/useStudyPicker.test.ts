// @vitest-environment jsdom

import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";

import {
  mockMetadata,
  mockRankings,
  mockVariables,
  TEST_API_URL,
} from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { createTestWrapper } from "@/test/render";

import { useStudyPicker } from "./useStudyPicker";

const RANK_URL = `${TEST_API_URL}/study-picker/rank`;

function setup(route = "/study-picker") {
  const { wrapper } = createTestWrapper({ route });

  return renderHook(useStudyPicker, { wrapper });
}

it("loads variables and metadata without requesting rankings", async () => {
  const { result } = setup();

  await waitFor(() => {
    expect(result.current.availableVariables).toEqual(mockVariables);
    expect(result.current.metadata).toEqual(mockMetadata);
  });

  act(() => result.current.submitRanking());

  expect(result.current.selectedVariables).toEqual([]);
  expect(result.current.submittedVariables).toEqual([]);
  expect(result.current.rankings).toEqual([]);
  expect(result.current.canRank).toBe(false);
  expect(result.current.hasSubmitted).toBe(false);
  expect(result.current.rankingQuery.fetchStatus).toBe("idle");
});

it("normalizes selections and manages the ranking lifecycle", async () => {
  let release!: () => void;

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  const rank = vi.fn<() => Promise<Response>>(async () => {
    await pending;
    return HttpResponse.json(mockRankings);
  });

  server.use(http.post(RANK_URL, rank));

  const { result } = setup();

  try {
    await waitFor(() => {
      expect(result.current.variablesQuery.isSuccess).toBe(true);
    });

    act(() => {
      result.current.updateSelectedVariables([
        " Age ",
        "Motor score",
        "Age",
        "",
      ]);
    });

    expect(result.current.selectedVariables).toEqual(mockVariables);
    expect(result.current.canRank).toBe(true);
    expect(result.current.hasSubmitted).toBe(false);
    expect(rank).not.toHaveBeenCalled();

    act(() => result.current.submitRanking());

    await waitFor(() => {
      expect(result.current.isRanking).toBe(true);
      expect(rank).toHaveBeenCalledTimes(1);
    });

    expect(result.current.submittedVariables).toEqual(mockVariables);
    expect(result.current.hasSubmitted).toBe(true);
    expect(result.current.canRank).toBe(false);
  } finally {
    release();
  }

  await waitFor(() => {
    expect(result.current.rankings).toEqual(mockRankings);
    expect(result.current.isRanking).toBe(false);
  });

  expect(result.current.canRank).toBe(true);

  // An equivalent selection should preserve the existing results.
  act(() => {
    result.current.updateSelectedVariables(["Age", " Motor score ", "Age"]);
  });

  expect(result.current.submittedVariables).toEqual(mockVariables);
  expect(result.current.rankings).toEqual(mockRankings);

  // Submitting the same selection should explicitly refetch.
  act(() => result.current.submitRanking());

  await waitFor(() => {
    expect(rank).toHaveBeenCalledTimes(2);
    expect(result.current.isRanking).toBe(false);
  });

  // Changing the selection should clear the previous submission.
  act(() => {
    result.current.updateSelectedVariables(["Motor score", "Age"]);
  });

  expect(result.current.selectedVariables).toEqual(["Motor score", "Age"]);
  expect(result.current.submittedVariables).toEqual([]);
  expect(result.current.rankings).toEqual([]);
  expect(result.current.hasSubmitted).toBe(false);
  expect(result.current.canRank).toBe(true);
});

it("distinguishes empty ranking results from an unsubmitted selection", async () => {
  server.use(http.post(RANK_URL, () => HttpResponse.json([])));

  const { result } = setup();

  await waitFor(() =>
    expect(result.current.variablesQuery.isSuccess).toBe(true),
  );
  act(() => result.current.updateSelectedVariables(["Age"]));
  act(() => result.current.submitRanking());

  await waitFor(() => {
    expect(result.current.rankingQuery.isSuccess).toBe(true);
  });

  expect(result.current.hasSubmitted).toBe(true);
  expect(result.current.rankings).toEqual([]);
});

it("exposes ranking errors and supports retrying", async () => {
  server.use(
    http.post(RANK_URL, () =>
      HttpResponse.json({ detail: "Ranking unavailable" }, { status: 503 }),
    ),
  );

  const { result } = setup();

  await waitFor(() =>
    expect(result.current.variablesQuery.isSuccess).toBe(true),
  );
  act(() => result.current.updateSelectedVariables(mockVariables));
  act(() => result.current.submitRanking());

  await waitFor(() => {
    expect(result.current.rankingQuery.isError).toBe(true);
  });

  expect(result.current.rankingQuery.error?.message).toBe(
    "Ranking unavailable",
  );
  expect(result.current.rankings).toEqual([]);
  expect(result.current.canRank).toBe(true);

  server.use(http.post(RANK_URL, () => HttpResponse.json(mockRankings)));

  act(() => result.current.submitRanking());

  await waitFor(() => {
    expect(result.current.rankings).toEqual(mockRankings);
    expect(result.current.rankingQuery.isSuccess).toBe(true);
  });
});

it("provides fallback data when initial queries fail", async () => {
  server.use(
    http.get(`${TEST_API_URL}/study-picker/variables`, () =>
      HttpResponse.error(),
    ),
    http.get(`${TEST_API_URL}/cohorts/metadata`, () => HttpResponse.error()),
  );

  const { result } = setup();

  await waitFor(() => {
    expect(result.current.variablesQuery.isError).toBe(true);
    expect(result.current.metadataQuery.isError).toBe(true);
  });

  expect(result.current.availableVariables).toEqual([]);
  expect(result.current.metadata).toEqual({});
  expect(result.current.canRank).toBe(false);
});

it("does not automatically rank a partial selection from a stale link", async () => {
  const { result } = setup(
    "/study-picker?variables=Age&variables=Removed&variables=Age&ranked=1",
  );
  await waitFor(() =>
    expect(result.current.selectedVariables).toEqual(["Age"]),
  );
  expect(result.current.hasSubmitted).toBe(false);
  expect(result.current.rankingQuery.isEnabled).toBe(false);

  act(() => result.current.submitRanking());
  await waitFor(() => expect(result.current.rankingQuery.isSuccess).toBe(true));
  expect(result.current.submittedVariables).toEqual(["Age"]);
});
