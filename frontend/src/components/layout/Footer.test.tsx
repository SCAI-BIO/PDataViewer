// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { expect, it, vi } from "vitest";

import { AnalyticsConsentContext } from "@/components/privacy/analytics-consent-context";

import { Footer } from "./Footer";

function LocationProbe() {
  const { pathname } = useLocation();

  return <output>{pathname}</output>;
}

function setup(analyticsAvailable = true) {
  const user = userEvent.setup();
  const openPreferences = vi.fn<() => void>();

  render(
    <MemoryRouter>
      <AnalyticsConsentContext.Provider
        value={{
          consent: "denied",
          analyticsAvailable,
          openPreferences,
        }}
      >
        <Footer />
        <LocationProbe />
      </AnalyticsConsentContext.Provider>
    </MemoryRouter>,
  );

  return { user, openPreferences };
}

it.each([
  {
    name: /Data Protection/,
    href: "https://www.scai.fraunhofer.de/en/data_protection.html",
  },
  {
    name: /Publishing Notes/,
    href: "https://www.scai.fraunhofer.de/en/publishing-notes.html",
  },
  {
    name: /Documentation/,
    href: "https://github.com/SCAI-BIO/PDataViewer/wiki",
  },
  {
    name: /GitHub/,
    href: "https://github.com/SCAI-BIO/PDataViewer",
  },
])("renders a safe external link for $name", ({ name, href }) => {
  setup();

  const link = screen.getByRole("link", { name });

  expect(link).toHaveAttribute("href", href);
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(link).toHaveAccessibleName(/opens in a new tab/);
});

it("supports internal navigation and renders copyright information", async () => {
  const { user } = setup();

  expect(screen.getByRole("contentinfo")).toHaveTextContent(
    `Copyright © ${new Date().getFullYear()}. Fraunhofer SCAI`,
  );

  await user.click(screen.getByRole("link", { name: "Contact Us" }));

  expect(screen.getByRole("status")).toHaveTextContent("/contact-us");
});

it("opens analytics preferences when analytics are available", async () => {
  const { user, openPreferences } = setup();

  await user.click(
    screen.getByRole("button", { name: "Analytics Preferences" }),
  );

  expect(openPreferences).toHaveBeenCalledTimes(1);
});

it("hides analytics preferences when analytics are unavailable", () => {
  setup(false);

  expect(
    screen.queryByRole("button", { name: "Analytics Preferences" }),
  ).not.toBeInTheDocument();
});
