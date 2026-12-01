// @vitest-environment jsdom

import { useQuery } from "@tanstack/react-query";
import { renderHook, screen, waitFor } from "@testing-library/react";
import { Link, useLocation } from "react-router";
import { describe, expect, it } from "vitest";

import { fetchCohorts } from "@/lib/api/cohorts";

import {
  createTestQueryClient,
  createTestWrapper,
  renderWithProviders,
} from "./render";

function NavigationProbe() {
  const { pathname } = useLocation();

  return (
    <>
      <output>{pathname}</output>
      <Link to="/cohorts">Cohorts</Link>
    </>
  );
}

describe("Testing infrastructure", () => {
  it("creates independent query clients", () => {
    const first = createTestQueryClient();
    const second = createTestQueryClient();

    first.setQueryData(["cohorts"], ["Study A"]);

    expect(first).not.toBe(second);

    expect(first.getQueryData(["cohorts"])).toEqual(["Study A"]);

    expect(second.getQueryData(["cohorts"])).toBeUndefined();

    first.clear();
    second.clear();
  });

  it("supports router navigation", async () => {
    const { user } = renderWithProviders(<NavigationProbe />, {
      route: "/study-picker",
    });

    expect(screen.getByRole("status")).toHaveTextContent("/study-picker");

    await user.click(screen.getByRole("link", { name: "Cohorts" }));

    expect(screen.getByRole("status")).toHaveTextContent("/cohorts");
  });

  it("supports TanStack Query hooks and MSW", async () => {
    const { wrapper, queryClient } = createTestWrapper();

    const { result } = renderHook(
      () =>
        useQuery({
          queryKey: ["cohorts"],
          queryFn: ({ signal }) => fetchCohorts(signal),
        }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    expect(result.current.data).toEqual(["Study A", "Study B"]);

    expect(queryClient.getQueryData(["cohorts"])).toEqual([
      "Study A",
      "Study B",
    ]);
  });
});
