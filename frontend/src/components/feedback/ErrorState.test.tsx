// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { ErrorState } from "./ErrorState";

it("renders an accessible error without a retry action", () => {
  render(<ErrorState message="Could not load data" />);

  expect(screen.getByRole("alert")).toHaveTextContent("Could not load data");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("renders additional error details and supports retrying", async () => {
  const user = userEvent.setup();
  const onRetry = vi.fn<() => void>();

  render(
    <ErrorState message="Request failed" onRetry={onRetry}>
      <p>Server unavailable</p>
    </ErrorState>,
  );

  expect(screen.getByRole("alert")).toHaveTextContent("Request failed");
  expect(screen.getByText("Server unavailable")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Retry" }));

  expect(onRetry).toHaveBeenCalledTimes(1);
});

it("supports polite announcements, inverse styling and custom retry labels", async () => {
  const user = userEvent.setup();
  const onRetry = vi.fn<() => void>();

  const { container } = render(
    <ErrorState
      message="Statistics unavailable"
      announcement="polite"
      variant="inverse"
      retryLabel="Retry refresh"
      onRetry={onRetry}
      className="custom-class"
    >
      <p>Previously loaded data remains available.</p>
    </ErrorState>,
  );

  const error = container.firstElementChild;

  expect(error).toHaveAttribute("aria-live", "polite");
  expect(error).toHaveClass("border-white/30", "custom-class");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  expect(screen.getByText("Statistics unavailable")).toBeInTheDocument();
  expect(
    screen.getByText("Previously loaded data remains available."),
  ).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Retry refresh" }));

  expect(onRetry).toHaveBeenCalledTimes(1);
});
