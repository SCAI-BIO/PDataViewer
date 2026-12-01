// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { LoadingState } from "./LoadingState";

it("renders an accessible loading message with a decorative spinner", () => {
  render(<LoadingState message="Loading measurements..." />);

  const status = screen.getByRole("status");

  expect(status).toHaveTextContent("Loading measurements...");
  expect(status.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
});

it("supports custom classes and updates the loading message", () => {
  const { rerender } = render(
    <LoadingState message="Loading..." className="custom-class" />,
  );

  expect(screen.getByRole("status")).toHaveClass("custom-class");

  rerender(
    <LoadingState message="Loading cohorts..." className="custom-class" />,
  );

  expect(screen.getByRole("status")).toHaveTextContent("Loading cohorts...");
});
