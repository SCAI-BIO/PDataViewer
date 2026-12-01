// @vitest-environment jsdom

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { mockModalities } from "@/test/mocks/handlers";

import { ModalitySelector } from "./ModalitySelector";

it("renders modalities with no initial selection", () => {
  render(
    <ModalitySelector
      modalities={mockModalities}
      value=""
      onValueChange={vi.fn<(modality: string) => void>()}
    />,
  );

  const group = screen.getByRole("group", {
    name: "Select a mapping modality",
  });

  expect(
    within(group)
      .getAllByRole("button", { pressed: false })
      .map((button) => button.textContent),
  ).toEqual(mockModalities);

  expect(
    within(group).queryByRole("button", { pressed: true }),
  ).not.toBeInTheDocument();
});

it("selects a different modality and ignores redundant selections", async () => {
  const user = userEvent.setup();
  const onValueChange = vi.fn<(modality: string) => void>();

  const props = {
    modalities: mockModalities,
    onValueChange,
  };

  const { rerender } = render(<ModalitySelector {...props} value="Clinical" />);

  const clinical = screen.getByRole("button", {
    name: "Clinical",
  });

  const demographics = screen.getByRole("button", {
    name: "Demographics",
  });

  expect(clinical).toHaveAttribute("aria-pressed", "true");
  expect(demographics).toHaveAttribute("aria-pressed", "false");

  await user.click(clinical);

  expect(onValueChange).not.toHaveBeenCalled();

  await user.click(demographics);

  expect(onValueChange).toHaveBeenCalledExactlyOnceWith("Demographics");

  rerender(<ModalitySelector {...props} value="Demographics" />);

  expect(clinical).toHaveAttribute("aria-pressed", "false");
  expect(demographics).toHaveAttribute("aria-pressed", "true");

  await user.click(demographics);

  expect(onValueChange).toHaveBeenCalledTimes(1);
});

it("prevents modality selection when disabled", async () => {
  const user = userEvent.setup();
  const onValueChange = vi.fn<(modality: string) => void>();

  render(
    <ModalitySelector
      modalities={mockModalities}
      value="Clinical"
      onValueChange={onValueChange}
      disabled
    />,
  );

  const group = screen.getByRole("group", {
    name: "Select a mapping modality",
  });

  expect(group).toBeDisabled();

  const clinical = within(group).getByRole("button", {
    name: "Clinical",
  });

  const demographics = within(group).getByRole("button", {
    name: "Demographics",
  });

  expect(clinical).toBeDisabled();
  expect(demographics).toBeDisabled();

  await user.click(demographics);

  expect(onValueChange).not.toHaveBeenCalled();
});
