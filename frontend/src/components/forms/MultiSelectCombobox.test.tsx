// @vitest-environment jsdom

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ComponentProps } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { MultiSelectCombobox } from "./MultiSelectCombobox";

type Props = ComponentProps<typeof MultiSelectCombobox>;

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function ControlledCombobox({
  value: initialValue,
  onValueChange,
  ...props
}: Props) {
  const [value, setValue] = useState(initialValue);

  return (
    <MultiSelectCombobox
      {...props}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange(next);
      }}
    />
  );
}

function setup(overrides: Partial<Props> = {}) {
  const user = userEvent.setup();
  const onValueChange = vi.fn<(value: string[]) => void>();

  const props: Props = {
    id: "variables",
    label: "Variables",
    items: ["Age", "Motor score", "Study Visit"],
    value: [],
    onValueChange,
    ...overrides,
  };

  render(<ControlledCombobox {...props} />);

  return {
    user,
    onValueChange,
    input: screen.getByRole("combobox", { name: "Variables" }),
  };
}

it("selects multiple options and keeps the dropdown open", async () => {
  const { user, input, onValueChange } = setup();

  await user.type(input, "age");

  await user.click(await screen.findByRole("option", { name: "Age" }));

  expect(onValueChange).toHaveBeenLastCalledWith(["Age"]);
  expect(input).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("1 selected")).toBeInTheDocument();

  await user.clear(input);
  await user.type(input, "motor");

  const option = await screen.findByRole("option", {
    name: "Motor score",
  });

  await waitFor(() => {
    expect(input).toHaveAttribute("aria-activedescendant", option.id);
  });

  await user.keyboard("{Enter}");

  expect(onValueChange).toHaveBeenLastCalledWith(["Age", "Motor score"]);

  expect(screen.getByText("2 selected")).toBeInTheDocument();
  expect(input).toHaveAttribute("placeholder", "Add another...");
});

it.each([false, true])(
  "removes individual selections and clears all with hideLabel=%s",
  async (hideLabel) => {
    const { user, input, onValueChange } = setup({
      value: ["Age", "Motor score"],
      hideLabel,
    });

    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(input).toHaveAttribute("placeholder", "Add another...");

    await user.click(screen.getByRole("button", { name: "Remove Age" }));

    expect(onValueChange).toHaveBeenLastCalledWith(["Motor score"]);
    expect(screen.getByText("1 selected")).toBeInTheDocument();

    expect(
      screen.queryByRole("button", { name: "Remove Age" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear all" }));

    expect(onValueChange).toHaveBeenLastCalledWith([]);

    expect(screen.queryByText("1 selected")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear all" }),
    ).not.toBeInTheDocument();

    expect(input).toHaveAttribute("placeholder", "Search...");
  },
);

it("supports helper text, custom placeholders and empty search results", async () => {
  const { user, input } = setup({
    placeholder: "Search variables",
    description: "Select variables to compare.",
    emptyMessage: "No variables match.",
  });

  expect(input).toHaveAttribute("placeholder", "Search variables");
  expect(input).toHaveAccessibleDescription("Select variables to compare.");

  await user.type(input, "nonexistent");

  expect(await screen.findByText("No variables match.")).toBeInTheDocument();

  expect(screen.queryByRole("option")).not.toBeInTheDocument();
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

it("disables selection, removal and clearing when explicitly disabled", () => {
  const { input } = setup({
    value: ["Age", "Motor score"],
    disabled: true,
  });

  expect(input).toBeDisabled();
  expect(screen.getByRole("button", { name: "Remove Age" })).toBeDisabled();
  expect(
    screen.getByRole("button", { name: "Remove Motor score" }),
  ).toBeDisabled();
  expect(screen.getByRole("button", { name: "Clear all" })).toBeDisabled();
});

it("keeps existing options available during loading", () => {
  const { input } = setup({ isLoading: true });

  expect(input).toBeEnabled();
  expect(input).toHaveAttribute("placeholder", "Search...");
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});
