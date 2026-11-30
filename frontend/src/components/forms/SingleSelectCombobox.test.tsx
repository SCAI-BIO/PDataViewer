// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { SingleSelectCombobox } from "./SingleSelectCombobox";

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function setup(
  overrides: Partial<ComponentProps<typeof SingleSelectCombobox>> = {},
) {
  const user = userEvent.setup();
  const onValueChange = vi.fn<(value: string) => void>();

  const props = {
    id: "variable",
    label: "Variable",
    items: ["Age", "Motor score", "Study Visit"],
    value: "",
    onValueChange,
    ...overrides,
  };

  const view = render(<SingleSelectCombobox {...props} />);

  return {
    ...view,
    props,
    user,
    onValueChange,
    input: screen.getByRole("combobox", { name: "Variable" }),
  };
}

it("searches and selects an option using a pointer", async () => {
  const { user, input, onValueChange, rerender, props } = setup();

  await user.type(input, "motor");

  const option = await screen.findByRole("option", {
    name: "Motor score",
  });

  expect(screen.queryByRole("option", { name: "Age" })).not.toBeInTheDocument();

  await user.click(option);

  expect(onValueChange).toHaveBeenLastCalledWith("Motor score");

  rerender(<SingleSelectCombobox {...props} value="Motor score" />);

  expect(input).toHaveValue("Motor score");
});

it("searches and selects an option using the keyboard", async () => {
  const { user, input, onValueChange } = setup();

  await user.type(input, "motor");

  const option = await screen.findByRole("option", {
    name: "Motor score",
  });

  await waitFor(() => {
    expect(input).toHaveAttribute("aria-activedescendant", option.id);
  });

  await user.keyboard("{Enter}");

  expect(onValueChange).toHaveBeenLastCalledWith("Motor score");
});

it.each([
  {
    isLoading: true,
    placeholder: "Loading options...",
    announcements: ["Loading available options."],
  },
  {
    isLoading: false,
    placeholder: "No options available",
    announcements: [],
  },
])(
  "disables empty comboboxes with isLoading=$isLoading",
  ({ isLoading, placeholder, announcements }) => {
    const { input } = setup({ items: [], isLoading });

    expect(input).toBeDisabled();
    expect(input).toHaveAttribute("placeholder", placeholder);

    expect(
      screen.queryAllByRole("status").map((status) => status.textContent),
    ).toEqual(announcements);
  },
);

it("supports helper text, custom placeholders and empty search results", async () => {
  const { user, input } = setup({
    placeholder: "Search variables",
    description: "Select a variable to compare.",
    emptyMessage: "No variables match.",
  });

  expect(input).toHaveAttribute("placeholder", "Search variables");
  expect(input).toHaveAccessibleDescription("Select a variable to compare.");

  await user.type(input, "nonexistent");

  expect(await screen.findByText("No variables match.")).toBeInTheDocument();

  expect(screen.queryByRole("option")).not.toBeInTheDocument();
});

it.each([
  { hideLabel: false, buttonName: "Clear selection" },
  { hideLabel: true, buttonName: "Clear variable selection" },
])(
  "clears the selection with hideLabel=$hideLabel",
  async ({ hideLabel, buttonName }) => {
    const { user, input, onValueChange, rerender, props } = setup({
      value: "Age",
      hideLabel,
    });

    expect(input).toHaveValue("Age");

    await user.click(screen.getByRole("button", { name: buttonName }));

    expect(onValueChange).toHaveBeenLastCalledWith("");

    rerender(<SingleSelectCombobox {...props} value="" />);

    expect(input).toHaveValue("");
    expect(
      screen.queryByRole("button", { name: buttonName }),
    ).not.toBeInTheDocument();
  },
);

it("disables selection and clearing when explicitly disabled", () => {
  const { input } = setup({
    value: "Age",
    disabled: true,
  });

  expect(input).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Clear selection" }),
  ).toBeDisabled();
});

it("keeps existing options available during loading", () => {
  const { input } = setup({ isLoading: true });

  expect(input).toBeEnabled();
  expect(input).toHaveAttribute("placeholder", "Search...");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
