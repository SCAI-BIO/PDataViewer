// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

describe("Testing infrastructure", () => {
  it("supports React rendering and DOM assertions", () => {
    render(<button type="button">Test button</button>);

    const button = screen.getByRole("button", {
      name: "Test button",
    });

    expect(button).toBeInTheDocument();
    expect(button).toBeEnabled();
    expect(button).toBeVisible();
  });
});
