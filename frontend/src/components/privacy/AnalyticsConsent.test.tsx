// @vitest-environment jsdom

import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { Link, MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type * as AnalyticsModule from "@/lib/analytics";
import { CONSENT_STORAGE_KEY, type AnalyticsConsent } from "@/lib/analytics";

import {
  AnalyticsConsentProvider,
  AnalyticsPageTracker,
} from "./AnalyticsConsent";
import { useAnalyticsConsent } from "./analytics-consent-context";

const mocks = vi.hoisted(() => ({
  configured: true,
  enableAnalytics: vi.fn<(pathname: string) => void>(),
  disableAnalytics: vi.fn<() => void>(),
  trackPageView: vi.fn<(pathname: string) => void>(),
  reload: vi.fn<() => void>(),
}));

vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof AnalyticsModule>()),
  get analyticsConfigured() {
    return mocks.configured;
  },
  enableAnalytics: mocks.enableAnalytics,
  disableAnalytics: mocks.disableAnalytics,
  trackPageView: mocks.trackPageView,
  reloadAfterAnalyticsWithdrawal: mocks.reload,
}));

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("DEV", true);

  mocks.configured = true;

  window.localStorage.clear();
});

afterEach(() => {
  window.localStorage.clear();
});

function ConsentProbe() {
  const { consent, analyticsAvailable, openPreferences } =
    useAnalyticsConsent();

  const { pathname, search } = useLocation();

  return (
    <>
      <output aria-label="Current analytics consent">
        {consent ?? "undecided"}
      </output>

      <output aria-label="Current route">
        {pathname}
        {search}
      </output>

      {analyticsAvailable && (
        <button type="button" onClick={openPreferences}>
          Analytics preferences
        </button>
      )}

      <Link to="/cohorts">Cohorts</Link>

      <Link to="/plot-longitudinal?cohort=Study+A&variables=Age">
        Follow-up for Study A
      </Link>

      <Link to="/plot-longitudinal?cohort=Study+B&variables=Age">
        Follow-up for Study B
      </Link>
    </>
  );
}

function setup(consent: AnalyticsConsent = null, route = "/") {
  if (consent !== null) {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, consent);
  }

  const user = userEvent.setup();

  const view = render(
    <StrictMode>
      <MemoryRouter initialEntries={[route]}>
        <AnalyticsConsentProvider>
          <AnalyticsPageTracker />
          <ConsentProbe />
        </AnalyticsConsentProvider>
      </MemoryRouter>
    </StrictMode>,
  );

  return { ...view, user };
}

function getBanner() {
  return screen.getByRole("region", {
    name: "Optional analytics",
  });
}

function queryBanner() {
  return screen.queryByRole("region", {
    name: "Optional analytics",
  });
}

function getConsent() {
  return screen.getByLabelText("Current analytics consent");
}

function synchronizeConsent(next: AnalyticsConsent, clearAll = false) {
  if (clearAll) {
    window.localStorage.clear();
  } else if (next === null) {
    window.localStorage.removeItem(CONSENT_STORAGE_KEY);
  } else {
    window.localStorage.setItem(CONSENT_STORAGE_KEY, next);
  }

  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: clearAll ? null : CONSENT_STORAGE_KEY,
        newValue: next,
        storageArea: window.localStorage,
      }),
    );
  });
}

it("does not track without consent and persists rejection across remounts", async () => {
  const { user, unmount } = setup();

  const banner = getBanner();

  expect(getConsent()).toHaveTextContent("undecided");

  expect(
    within(banner).queryByRole("button", {
      name: "Close preferences",
    }),
  ).not.toBeInTheDocument();

  const privacyLink = within(banner).getByRole("link", {
    name: /Data protection information/,
  });

  expect(privacyLink).toHaveAttribute(
    "href",
    "https://www.scai.fraunhofer.de/en/data_protection.html",
  );

  expect(privacyLink).toHaveAttribute("target", "_blank");
  expect(privacyLink).toHaveAttribute("rel", "noopener noreferrer");

  expect(mocks.enableAnalytics).not.toHaveBeenCalled();
  expect(mocks.trackPageView).not.toHaveBeenCalled();

  await user.click(
    within(banner).getByRole("button", {
      name: "Reject optional analytics",
    }),
  );

  expect(getConsent()).toHaveTextContent("denied");
  expect(queryBanner()).not.toBeInTheDocument();

  expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBe("denied");

  await user.click(screen.getByRole("link", { name: "Cohorts" }));

  expect(mocks.enableAnalytics).not.toHaveBeenCalled();
  expect(mocks.trackPageView).not.toHaveBeenCalled();
  expect(mocks.disableAnalytics).not.toHaveBeenCalled();
  expect(mocks.reload).not.toHaveBeenCalled();

  unmount();
  setup();

  expect(getConsent()).toHaveTextContent("denied");
  expect(queryBanner()).not.toBeInTheDocument();
  expect(mocks.trackPageView).not.toHaveBeenCalled();
});

it("tracks page changes after consent without tracking search parameters or duplicate renders", async () => {
  const { user } = setup(
    null,
    "/plot-longitudinal?cohort=Study+A&variables=Age",
  );

  expect(mocks.trackPageView).not.toHaveBeenCalled();

  await user.click(
    within(getBanner()).getByRole("button", {
      name: "Allow analytics",
    }),
  );

  expect(getConsent()).toHaveTextContent("granted");
  expect(queryBanner()).not.toBeInTheDocument();

  expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBe("granted");

  expect(mocks.enableAnalytics).toHaveBeenCalledExactlyOnceWith(
    "/plot-longitudinal",
  );

  expect(mocks.trackPageView).toHaveBeenCalledExactlyOnceWith(
    "/plot-longitudinal",
  );

  await user.click(
    screen.getByRole("link", {
      name: "Follow-up for Study B",
    }),
  );

  expect(screen.getByLabelText("Current route")).toHaveTextContent(
    "/plot-longitudinal?cohort=Study+B&variables=Age",
  );

  expect(mocks.trackPageView).toHaveBeenCalledTimes(1);

  await user.click(
    screen.getByRole("button", {
      name: "Analytics preferences",
    }),
  );

  expect(getBanner()).toBeInTheDocument();

  await user.click(
    within(getBanner()).getByRole("button", {
      name: "Close preferences",
    }),
  );

  expect(queryBanner()).not.toBeInTheDocument();
  expect(getConsent()).toHaveTextContent("granted");
  expect(mocks.trackPageView).toHaveBeenCalledTimes(1);

  await user.click(screen.getByRole("link", { name: "Cohorts" }));

  await user.click(
    screen.getByRole("link", {
      name: "Follow-up for Study A",
    }),
  );

  expect(mocks.trackPageView.mock.calls).toEqual([
    ["/plot-longitudinal"],
    ["/cohorts"],
    ["/plot-longitudinal"],
  ]);

  expect(mocks.enableAnalytics.mock.calls).toEqual([
    ["/plot-longitudinal"],
    ["/cohorts"],
    ["/plot-longitudinal"],
  ]);

  expect(mocks.disableAnalytics).not.toHaveBeenCalled();
  expect(mocks.reload).not.toHaveBeenCalled();
});

it("disables analytics and persists withdrawal before reloading", async () => {
  const { user } = setup("granted");

  expect(queryBanner()).not.toBeInTheDocument();

  expect(mocks.enableAnalytics).toHaveBeenCalledExactlyOnceWith("/");
  expect(mocks.trackPageView).toHaveBeenCalledExactlyOnceWith("/");

  let consentAtReload: string | null | undefined;

  mocks.reload.mockImplementationOnce(() => {
    consentAtReload = window.localStorage.getItem(CONSENT_STORAGE_KEY);
  });

  await user.click(
    screen.getByRole("button", {
      name: "Analytics preferences",
    }),
  );

  await user.click(
    within(getBanner()).getByRole("button", {
      name: "Reject optional analytics",
    }),
  );

  expect(getConsent()).toHaveTextContent("denied");
  expect(queryBanner()).not.toBeInTheDocument();

  expect(mocks.disableAnalytics).toHaveBeenCalledTimes(1);
  expect(mocks.reload).toHaveBeenCalledTimes(1);

  expect(mocks.disableAnalytics).toHaveBeenCalledBefore(mocks.reload);

  expect(consentAtReload).toBe("denied");

  expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBe("denied");

  await user.click(screen.getByRole("link", { name: "Cohorts" }));

  expect(mocks.trackPageView).toHaveBeenCalledTimes(1);
});

it("synchronizes granted consent from another tab and ignores unrelated storage events", () => {
  setup("denied", "/cohorts");

  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", {
        key: "unrelated-setting",
        newValue: "granted",
        storageArea: window.localStorage,
      }),
    );
  });

  expect(getConsent()).toHaveTextContent("denied");
  expect(mocks.trackPageView).not.toHaveBeenCalled();

  synchronizeConsent("granted");

  expect(getConsent()).toHaveTextContent("granted");
  expect(queryBanner()).not.toBeInTheDocument();

  expect(mocks.enableAnalytics).toHaveBeenCalledExactlyOnceWith("/cohorts");

  expect(mocks.trackPageView).toHaveBeenCalledExactlyOnceWith("/cohorts");

  expect(mocks.reload).not.toHaveBeenCalled();
});

it.each([
  { label: "consent removal", clearAll: false },
  { label: "storage clearance", clearAll: true },
])("reopens the consent banner after $label", ({ clearAll }) => {
  setup("denied");

  synchronizeConsent(null, clearAll);

  expect(getConsent()).toHaveTextContent("undecided");
  expect(getBanner()).toBeInTheDocument();

  expect(mocks.enableAnalytics).not.toHaveBeenCalled();
  expect(mocks.trackPageView).not.toHaveBeenCalled();
  expect(mocks.disableAnalytics).not.toHaveBeenCalled();
  expect(mocks.reload).not.toHaveBeenCalled();
});

it.each([
  {
    label: "rejection",
    next: "denied",
    clearAll: false,
  },
  {
    label: "consent removal",
    next: null,
    clearAll: false,
  },
  {
    label: "storage clearance",
    next: null,
    clearAll: true,
  },
] as const)(
  "disables analytics and reloads after cross-tab $label",
  ({ next, clearAll }) => {
    setup("granted");

    expect(mocks.trackPageView).toHaveBeenCalledExactlyOnceWith("/");

    synchronizeConsent(next, clearAll);

    expect(mocks.disableAnalytics).toHaveBeenCalledTimes(1);
    expect(mocks.reload).toHaveBeenCalledTimes(1);

    expect(mocks.disableAnalytics).toHaveBeenCalledBefore(mocks.reload);

    expect(mocks.trackPageView).toHaveBeenCalledTimes(1);

    expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBe(next);
  },
);

it("supports consent preferences in development without configured analytics", async () => {
  mocks.configured = false;

  const { user } = setup();

  expect(
    within(getBanner()).getByText(/Development preview:/),
  ).toBeInTheDocument();

  expect(
    screen.getByRole("button", {
      name: "Analytics preferences",
    }),
  ).toBeEnabled();

  await user.click(
    within(getBanner()).getByRole("button", {
      name: "Reject optional analytics",
    }),
  );

  expect(getConsent()).toHaveTextContent("denied");
  expect(queryBanner()).not.toBeInTheDocument();

  expect(window.localStorage.getItem(CONSENT_STORAGE_KEY)).toBe("denied");
});

it("hides consent controls in production when analytics is not configured", () => {
  mocks.configured = false;
  vi.stubEnv("DEV", false);

  setup();

  expect(queryBanner()).not.toBeInTheDocument();

  expect(
    screen.queryByRole("button", {
      name: "Analytics preferences",
    }),
  ).not.toBeInTheDocument();

  expect(mocks.enableAnalytics).not.toHaveBeenCalled();
  expect(mocks.trackPageView).not.toHaveBeenCalled();
});
