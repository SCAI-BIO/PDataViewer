// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { expect, it } from "vitest";

import type { CohortData } from "@/lib/api/cohorts";
import { mockMetadata } from "@/test/mocks/handlers";

import { useCohortsTable } from "./useCohortsTable";

const cohorts: CohortData[] = [
  {
    ...mockMetadata["Study A"],
    cohort: "Study 10",
    participants: 20,
  },
  {
    ...mockMetadata["Study A"],
    cohort: "Study 2",
    participants: 100,
  },
  {
    ...mockMetadata["Study B"],
    cohort: "Study 1",
    participants: null,
  },
  {
    ...mockMetadata["Study B"],
    cohort: "Study 3",
    participants: 0,
  },
];

it("sorts cohorts alphanumerically and uses stable row identifiers", () => {
  const { result } = renderHook(() => useCohortsTable(cohorts));

  expect(result.current.state.sorting).toEqual([{ id: "cohort", desc: false }]);

  expect(result.current.getRowModel().rows.map((row) => row.id)).toEqual([
    "Study 1",
    "Study 2",
    "Study 3",
    "Study 10",
  ]);
});

it.each([
  { desc: false, expected: [0, 20, 100, null] },
  { desc: true, expected: [100, 20, 0, null] },
])("sorts participant counts with desc=$desc", ({ desc, expected }) => {
  const { result } = renderHook(() => useCohortsTable(cohorts));

  act(() => {
    result.current.setSorting([{ id: "participants", desc }]);
  });

  expect(
    result.current.getRowModel().rows.map((row) => row.original.participants),
  ).toEqual(expected);
});

it("disables sorting for non-sortable columns", () => {
  const { result } = renderHook(() => useCohortsTable(cohorts));

  const unsortable = result.current
    .getAllLeafColumns()
    .filter((column) => !column.getCanSort())
    .map((column) => column.id);

  expect(unsortable).toEqual(["followUpInterval", "doi", "link"]);
});

it("handles empty cohort data", () => {
  const { result } = renderHook(() => useCohortsTable([]));

  expect(result.current.getRowModel().rows).toEqual([]);
});
