// @vitest-environment jsdom

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

import { Header } from "./Header";

beforeEach(() => {
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);
});

function LocationProbe() {
  const { pathname } = useLocation();

  return <output>{pathname}</output>;
}

function setup(route = "/") {
  const user = userEvent.setup();

  render(
    <MemoryRouter initialEntries={[route]}>
      <Header />
      <LocationProbe />
    </MemoryRouter>,
  );

  return { user };
}

it("renders the desktop navigation with correct destinations", () => {
  setup("/cohorts");

  const navigation = screen.getByRole("navigation", {
    name: "Main navigation",
  });

  expect(
    within(navigation)
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]),
  ).toEqual([
    ["Cohorts", "/cohorts"],
    ["Biomarkers", "/biomarkers"],
    ["Study Picker", "/study-picker"],
    ["Longitudinal", "/longitudinal"],
    ["Mappings", "/mappings"],
    ["Race", "/races"],
    ["Contact Us", "/contact-us"],
  ]);

  expect(
    within(navigation).getByRole("link", { name: "Cohorts" }),
  ).toHaveAttribute("aria-current", "page");

  expect(
    within(navigation).getByRole("link", { name: "Biomarkers" }),
  ).not.toHaveAttribute("aria-current");
});

it("supports desktop navigation and returning home", async () => {
  const { user } = setup();

  await user.click(screen.getByRole("link", { name: "Biomarkers" }));

  expect(screen.getByRole("status")).toHaveTextContent("/biomarkers");

  expect(screen.getByRole("link", { name: "Biomarkers" })).toHaveAttribute(
    "aria-current",
    "page",
  );

  await user.click(screen.getByRole("link", { name: "PDataViewer home" }));

  expect(screen.getByRole("status").textContent).toBe("/");
});

it("renders a safe external GitHub link", () => {
  setup();

  const link = screen.getByRole("link", {
    name: "View PDataViewer on GitHub (opens in a new tab)",
  });

  expect(link).toHaveAttribute(
    "href",
    "https://github.com/SCAI-BIO/PDataViewer",
  );
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
});

it("opens the mobile menu and navigates to another page", async () => {
  const { user } = setup("/cohorts");

  const trigger = screen.getByRole("button", {
    name: "Navigation menu",
  });

  await user.click(trigger);

  const menu = await screen.findByRole("menu", {
    name: "Main navigation",
  });

  expect(within(menu).getAllByRole("menuitem")).toHaveLength(8);

  expect(within(menu).getByRole("menuitem", { name: "Home" })).toHaveAttribute(
    "href",
    "/",
  );

  expect(
    within(menu).getByRole("menuitem", { name: "Cohorts" }),
  ).toHaveAttribute("aria-current", "page");

  await user.click(within(menu).getByRole("menuitem", { name: "Biomarkers" }));

  await waitFor(() => {
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  expect(await screen.findByRole("status")).toHaveTextContent("/biomarkers");
});

it("marks Study Picker as the current section on variable-specific follow-up pages", async () => {
  const { user } = setup("/plot-longitudinal");

  await user.click(screen.getByRole("button", { name: "Navigation menu" }));

  const menu = await screen.findByRole("menu", {
    name: "Main navigation",
  });

  expect(
    within(menu).getByRole("menuitem", { name: "Study Picker" }),
  ).toHaveAttribute("aria-current", "location");

  expect(
    within(menu).getByRole("menuitem", { name: "Longitudinal" }),
  ).not.toHaveAttribute("aria-current");

  await user.keyboard("{Escape}");

  await waitFor(() => {
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});
