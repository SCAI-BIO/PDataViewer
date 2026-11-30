// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { EmptyState } from "./EmptyState";

it("renders the message without optional content", () => {
  render(<EmptyState message="No data available" />);

  expect(screen.getByText("No data available")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("renders a rich description and custom class", () => {
  const { container } = render(
    <EmptyState
      message="No measurements available"
      description={
        <>
          Try selecting <strong>another variable</strong>.
        </>
      }
      className="custom-class"
    />,
  );

  expect(screen.getByText("another variable")).toBeInTheDocument();
  expect(container.firstElementChild).toHaveClass("custom-class");
});

it("renders an interactive action", async () => {
  const user = userEvent.setup();
  const onAction = vi.fn<() => void>();

  render(
    <EmptyState
      message="No matching cohorts"
      action={
        <button type="button" onClick={onAction}>
          Change selection
        </button>
      }
    />,
  );

  await user.click(screen.getByRole("button", { name: "Change selection" }));

  expect(onAction).toHaveBeenCalledTimes(1);
});
