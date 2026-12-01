// @vitest-environment jsdom

import { QueryClient, useQueryClient } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { expect, it, onTestFinished } from "vitest";

import { AppProviders } from "./AppProviders";

it("provides a QueryClient with the production query defaults", () => {
  const { result } = renderHook(useQueryClient, {
    wrapper: AppProviders,
  });

  expect(result.current).toBeInstanceOf(QueryClient);

  expect(result.current.getDefaultOptions().queries).toMatchObject({
    staleTime: 60_000,
    retry: 1,
  });
});

it("preserves the query client and cached data across renders and remounts", () => {
  const { result, rerender, unmount } = renderHook(useQueryClient, {
    wrapper: AppProviders,
  });

  const client = result.current;

  onTestFinished(() => {
    client.clear();
  });

  const queryKey = ["provider-test", "cohorts"];
  const cohorts = ["Study A", "Study B"];

  client.setQueryData(queryKey, cohorts);

  rerender();

  expect(result.current).toBe(client);
  expect(result.current.getQueryData(queryKey)).toEqual(cohorts);

  unmount();

  const remounted = renderHook(useQueryClient, {
    wrapper: AppProviders,
  });

  expect(remounted.result.current).toBe(client);

  expect(remounted.result.current.getQueryData(queryKey)).toEqual(cohorts);
});
