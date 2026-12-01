// @vitest-environment jsdom

import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type * as AnalyticsModule from "@/lib/analytics";
import { CONSENT_STORAGE_KEY, type AnalyticsConsent } from "@/lib/analytics";
import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";
import { renderWithProviders } from "@/test/render";

import { AppRouter } from "./router";

const ROUTE_LOAD_TIMEOUT = 5_000;

const mocks = vi.hoisted(() => ({
  enableAnalytics: vi.fn<(pathname: string) => void>(),
  trackPageView: vi.fn<(pathname: string) => void>(),
  disableAnalytics: vi.fn<() => void>(),
  reload: vi.fn<() => void>(),
}));

vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof AnalyticsModule>()),
  analyticsConfigured: true,
  enableAnalytics: mocks.enableAnalytics,
  trackPageView: mocks.trackPageView,
  disableAnalytics: mocks.disableAnalytics,
  reloadAfterAnalyticsWithdrawal: mocks.reload,
}));

const HOME_HEADING = "Explore Parkinson's disease cohort data";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("BASE_UI_ANIMATIONS_DISABLED", true);

  window.localStorage.clear();

  // Prevent automatically rendered charts in router-level tests.
  // Chart rendering is covered by dedicated component tests.
  server.use(
    http.get(`${TEST_API_URL}/longitudinal/:variable`, () =>
      HttpResponse.json([]),
    ),
    http.get(`${TEST_API_URL}/longitudinal/:variable/:cohort`, () =>
      HttpResponse.json([]),
    ),
    http.get(`${TEST_API_URL}/races/distribution`, () => HttpResponse.json([])),
  );
});

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

function setup(route = "/", consent: AnalyticsConsent = "denied") {
  window.history.replaceState(null, "", `/#${route}`);

  if (consent !== null) {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, consent);
  }

  return renderWithProviders(<AppRouter />, {
    route: null,
  });
}

function getAppHeader() {
  const header = screen
    .getByRole("link", { name: "PDataViewer home" })
    .closest("header");

  if (!header) {
    throw new Error("Application header not found");
  }

  return header;
}

function getAppFooter() {
  const footer = screen
    .getByRole("navigation", { name: "Legal links" })
    .closest("footer");

  if (!footer) {
    throw new Error("Application footer not found");
  }

  return footer;
}

it("preserves the shared layout while the contact page loads", async () => {
  setup("/contact-us");

  expect(screen.getByText("Loading page...")).toBeInTheDocument();

  const header = getAppHeader();
  const footer = getAppFooter();

  expect(
    await screen.findByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeInTheDocument();

  expect(getAppHeader()).toBe(header);
  expect(getAppFooter()).toBe(footer);

  expect(screen.queryByText("Loading page...")).not.toBeInTheDocument();
});

it.each([
  {
    path: "/",
    heading: HOME_HEADING,
  },
  {
    path: "/cohorts",
    heading: "Cohort Studies",
  },
  {
    path: "/biomarkers",
    heading: "Biomarkers",
  },
  {
    path: "/study-picker",
    heading: "Study Picker",
  },
  {
    path: "/longitudinal",
    heading: "Longitudinal Measurement Availability",
  },
  {
    path: "/mappings",
    heading: "Variable Mappings",
  },
  {
    path: "/races",
    heading: "Race Distribution",
  },
])("renders the application route $path", async ({ path, heading }) => {
  const { queryClient } = setup(path);

  expect(
    await screen.findByRole(
      "heading",
      {
        name: heading,
        level: 1,
      },
      { timeout: ROUTE_LOAD_TIMEOUT },
    ),
  ).toBeInTheDocument();

  expect(getAppHeader()).toBeInTheDocument();
  expect(getAppFooter()).toBeInTheDocument();

  expect(window.location.hash).toBe(`#${path}`);

  expect(
    screen.queryByRole("region", {
      name: "Optional analytics",
    }),
  ).not.toBeInTheDocument();

  expect(mocks.enableAnalytics).not.toHaveBeenCalled();
  expect(mocks.trackPageView).not.toHaveBeenCalled();

  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
});

it("supports direct navigation to a variable-specific follow-up URL", async () => {
  const path =
    "/plot-longitudinal?cohort=Study+A&variables=Age&variables=Study+Visit";

  setup(path);

  expect(
    await screen.findByRole("heading", {
      name: "Measurement Availability by Variable",
      level: 1,
    }),
  ).toBeInTheDocument();

  const information = screen.getByRole("region", {
    name: "Selected study information",
  });

  expect(within(information).getByText("Study A")).toBeInTheDocument();

  expect(
    within(information).getByText("Selected variables (2)"),
  ).toBeInTheDocument();

  expect(
    await screen.findByText("No measurements to visualize"),
  ).toBeInTheDocument();

  expect(window.location.hash).toBe(`#${path}`);
});

it("preserves the layout and analytics preferences across navigation", async () => {
  const { user, queryClient } = setup();

  const header = getAppHeader();
  const footer = getAppFooter();

  await user.click(
    within(footer).getByRole("button", {
      name: "Analytics Preferences",
    }),
  );

  const preferences = screen.getByRole("region", {
    name: "Optional analytics",
  });

  expect(preferences).toBeInTheDocument();

  await user.click(
    screen.getByRole("link", {
      name: "Browse cohorts",
    }),
  );

  expect(
    await screen.findByRole("heading", {
      name: "Cohort Studies",
      level: 1,
    }),
  ).toBeInTheDocument();

  expect(window.location.hash).toBe("#/cohorts");

  expect(getAppHeader()).toBe(header);
  expect(getAppFooter()).toBe(footer);

  expect(
    screen.getByRole("region", {
      name: "Optional analytics",
    }),
  ).toBe(preferences);

  const navigation = within(header).getByRole("navigation", {
    name: "Main navigation",
  });

  expect(
    within(navigation).getByRole("link", {
      name: "Cohorts",
    }),
  ).toHaveAttribute("aria-current", "page");

  expect(mocks.trackPageView).not.toHaveBeenCalled();

  await user.click(
    within(preferences).getByRole("button", {
      name: "Allow analytics",
    }),
  );

  expect(preferences).not.toBeInTheDocument();

  expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBe("granted");

  expect(mocks.trackPageView).toHaveBeenCalledExactlyOnceWith("/cohorts");

  await user.click(
    within(header).getByRole("link", {
      name: "PDataViewer home",
    }),
  );

  expect(
    await screen.findByRole("heading", {
      name: HOME_HEADING,
      level: 1,
    }),
  ).toBeInTheDocument();

  expect(window.location.hash).toBe("#/");

  expect(getAppHeader()).toBe(header);
  expect(getAppFooter()).toBe(footer);

  expect(mocks.trackPageView.mock.calls).toEqual([["/cohorts"], ["/"]]);

  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
});

it("redirects unknown routes to the homepage without adding a history entry", async () => {
  const historyLength = window.history.length;

  const { queryClient } = setup("/unknown-route");

  expect(
    await screen.findByRole("heading", {
      name: HOME_HEADING,
      level: 1,
    }),
  ).toBeInTheDocument();

  expect(window.location.hash).toBe("#/");
  expect(window.history.length).toBe(historyLength);

  expect(getAppHeader()).toBeInTheDocument();
  expect(getAppFooter()).toBeInTheDocument();

  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
});
