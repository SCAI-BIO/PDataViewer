// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { Metadata } from "@/lib/api/cohorts";
import {
  mockMetadata,
  mockRankings,
  mockVariables,
} from "@/test/mocks/handlers";

import type { RankedCohort } from "../types";
import { useRankingTable } from "./useRankingTable";

interface RankingProps {
  rankings: readonly RankedCohort[];
  metadata: Metadata;
  submittedVariables: readonly string[];
}

function setup(
  initialProps: RankingProps = {
    rankings: mockRankings,
    metadata: mockMetadata,
    submittedVariables: mockVariables,
  },
) {
  return renderHook(
    ({ rankings, metadata, submittedVariables }) =>
      useRankingTable(rankings, metadata, submittedVariables),
    { initialProps },
  );
}

it("preserves ranking order and uses cohort names as row identifiers", () => {
  const { result } = setup({
    rankings: mockRankings.toReversed(),
    metadata: mockMetadata,
    submittedVariables: mockVariables,
  });

  expect(result.current.getRowModel().rows).toMatchObject([
    {
      id: "Study B",
      original: {
        rank: 1,
        cohort: "Study B",
        availableVariables: ["Age"],
        color: "#059669",
      },
    },
    {
      id: "Study A",
      original: {
        rank: 2,
        cohort: "Study A",
        availableVariables: ["Age", "Motor score"],
        color: "#2563eb",
      },
    },
  ]);
});

it("updates table rows when ranking inputs change", () => {
  const { result, rerender } = setup();

  rerender({
    rankings: [mockRankings[0]],
    metadata: {},
    submittedVariables: ["Age"],
  });

  expect(result.current.getRowModel().rows).toMatchObject([
    {
      id: "Study A",
      original: {
        rank: 1,
        cohort: "Study A",
        availableVariables: ["Age"],
        color: null,
        accessLink: null,
        longitudinalDataAvailable: null,
      },
    },
  ]);
});

it("handles empty ranking results", () => {
  const { result } = setup({
    rankings: [],
    metadata: mockMetadata,
    submittedVariables: mockVariables,
  });

  expect(result.current.getRowModel().rows).toEqual([]);
});
