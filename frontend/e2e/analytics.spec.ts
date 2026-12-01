import type { Page } from "@playwright/test";

import { CONSENT_STORAGE_KEY } from "../src/lib/analytics";

import { expect, test } from "./fixtures";

const DENIED_CONSENT = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};

function getBanner(page: Page) {
  return page.getByRole("region", {
    name: "Optional analytics",
  });
}

function getAnalyticsScript(page: Page) {
  return page.locator("script#pdataviewer-ga4");
}

function getAnalyticsRequests(requests: readonly string[]) {
  return requests.filter((url) =>
    url.startsWith("https://www.googletagmanager.com/gtag/js?"),
  );
}

async function readConsent(page: Page) {
  return page.evaluate(
    (key) => window.localStorage.getItem(key),
    CONSENT_STORAGE_KEY,
  );
}

async function readDataLayer(page: Page) {
  return page.evaluate(() => window.dataLayer ?? []);
}

async function getPageViews(page: Page) {
  return page.evaluate(() =>
    (window.dataLayer ?? []).filter(
      ([command, event]) => command === "event" && event === "page_view",
    ),
  );
}

async function openContactPage(page: Page) {
  await page.goto("/#/contact-us");

  await expect(
    page.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();
}

async function expectNoAnalytics(page: Page) {
  await expect(getAnalyticsScript(page)).toHaveCount(0);

  expect(await readDataLayer(page)).toEqual([]);
}

test("does not initialize analytics before consent and persists rejection across reloads", async ({
  page,
  network,
}) => {
  await openContactPage(page);

  const banner = getBanner(page);

  await expect(banner).toBeVisible();

  expect(await readConsent(page)).toBeNull();

  await expectNoAnalytics(page);

  expect(getAnalyticsRequests(network.blockedExternalRequests)).toEqual([]);

  await banner
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(banner).toBeHidden();

  expect(await readConsent(page)).toBe("denied");

  await expectNoAnalytics(page);

  await page.reload();

  await expect(
    page.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();

  await expect(banner).toBeHidden();

  expect(await readConsent(page)).toBe("denied");

  await page
    .getByRole("link", {
      name: "PDataViewer home",
    })
    .click();

  await expect(page).toHaveURL(/#\/$/);

  await expect(
    page.getByRole("heading", {
      name: "Explore Parkinson's disease cohort data",
      level: 1,
    }),
  ).toBeVisible();

  await expectNoAnalytics(page);

  expect(getAnalyticsRequests(network.blockedExternalRequests)).toEqual([]);

  // Users can reopen and close preferences without changing consent.
  await page
    .getByRole("button", {
      name: "Analytics Preferences",
    })
    .click();

  await expect(banner).toBeVisible();

  await banner
    .getByRole("button", {
      name: "Close preferences",
    })
    .click();

  await expect(banner).toBeHidden();

  expect(await readConsent(page)).toBe("denied");

  await expectNoAnalytics(page);
});

test("initializes analytics after consent without exposing research parameters or duplicating page views", async ({
  page,
  network,
}) => {
  await page.goto("/#/plot-longitudinal?cohort=Study+A&variables=Age");

  await expect(
    page.getByRole("heading", {
      name: "Measurement Availability by Variable",
      level: 1,
    }),
  ).toBeVisible();

  const banner = getBanner(page);

  const origin = new URL(page.url()).origin;
  const safeLocation = `${origin}/#/plot-longitudinal`;

  await expectNoAnalytics(page);

  await banner
    .getByRole("button", {
      name: "Allow analytics",
    })
    .click();

  await expect(banner).toBeHidden();

  expect(await readConsent(page)).toBe("granted");

  await expect(getAnalyticsScript(page)).toHaveCount(1);

  await expect
    .poll(() => getAnalyticsRequests(network.blockedExternalRequests))
    .toHaveLength(1);

  const commands = await readDataLayer(page);

  // Denied defaults must precede analytics consent.
  expect(commands.slice(0, 2)).toEqual([
    ["consent", "default", DENIED_CONSENT],
    [
      "consent",
      "update",
      {
        ...DENIED_CONSENT,
        analytics_storage: "granted",
      },
    ],
  ]);

  expect(commands).toEqual(
    expect.arrayContaining([
      [
        "config",
        expect.any(String),
        expect.objectContaining({
          send_page_view: false,
          cookie_prefix: "pdv",
          cookie_domain: "none",
          allow_google_signals: false,
          allow_ad_personalization_signals: false,
          page_location: safeLocation,
          page_title: "Variable-specific Follow-up | PDataViewer",
        }),
      ],
    ]),
  );

  const firstPageView = [
    "event",
    "page_view",
    expect.objectContaining({
      page_location: safeLocation,
      page_title: "Variable-specific Follow-up | PDataViewer",
    }),
  ];

  await expect.poll(() => getPageViews(page)).toEqual([firstPageView]);

  const documentStart = await page.evaluate(() => performance.timeOrigin);

  // Changing research parameters must not generate another page view.
  await page.goto("/#/plot-longitudinal?cohort=Study+B&variables=Age");

  await expect(
    page
      .getByRole("region", {
        name: "Selected study information",
      })
      .getByText("Study B", { exact: true }),
  ).toBeVisible();

  expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentStart);

  expect(await getPageViews(page)).toEqual([firstPageView]);

  // Navigating to a different feature generates a new page view.
  await page
    .getByRole("navigation", {
      name: "About links",
    })
    .getByRole("link", {
      name: "Contact Us",
    })
    .click();

  await expect(page).toHaveURL(/#\/contact-us$/);

  await expect
    .poll(() => getPageViews(page))
    .toEqual([
      firstPageView,
      [
        "event",
        "page_view",
        expect.objectContaining({
          page_location: `${origin}/#/contact-us`,
          page_title: "Contact Us | PDataViewer",
        }),
      ],
    ]);

  await expect(getAnalyticsScript(page)).toHaveCount(1);

  expect(getAnalyticsRequests(network.blockedExternalRequests)).toHaveLength(1);
});

test("synchronizes consent across tabs and reloads both documents when consent is withdrawn", async ({
  page,
  context,
  network,
}) => {
  await openContactPage(page);

  const secondPage = await context.newPage();

  await openContactPage(secondPage);

  const firstBanner = getBanner(page);
  const secondBanner = getBanner(secondPage);

  await expect(firstBanner).toBeVisible();
  await expect(secondBanner).toBeVisible();

  await expectNoAnalytics(page);
  await expectNoAnalytics(secondPage);

  // Grant consent in the first tab.
  await firstBanner
    .getByRole("button", {
      name: "Allow analytics",
    })
    .click();

  await expect(firstBanner).toBeHidden();

  // The actual browser storage event updates the second tab.
  await expect(secondBanner).toBeHidden();

  expect(await readConsent(page)).toBe("granted");
  expect(await readConsent(secondPage)).toBe("granted");

  await expect(getAnalyticsScript(page)).toHaveCount(1);

  await expect(getAnalyticsScript(secondPage)).toHaveCount(1);

  await expect
    .poll(() => getAnalyticsRequests(network.blockedExternalRequests))
    .toHaveLength(2);

  const origin = new URL(page.url()).origin;

  // Simulate first-party analytics cookies without running Google code.
  await context.addCookies([
    {
      name: "pdv_ga",
      value: "test-client",
      url: `${origin}/`,
    },
    {
      name: "pdv_ga_session",
      value: "test-session",
      url: `${origin}/`,
    },
    {
      name: "unrelated_cookie",
      value: "preserve-me",
      url: `${origin}/`,
    },
  ]);

  const cookiesBefore = await context.cookies(origin);

  expect(cookiesBefore.map(({ name }) => name)).toEqual(
    expect.arrayContaining(["pdv_ga", "pdv_ga_session", "unrelated_cookie"]),
  );

  const firstDocumentStart = await page.evaluate(() => performance.timeOrigin);

  const secondDocumentStart = await secondPage.evaluate(
    () => performance.timeOrigin,
  );

  // Withdraw consent from the second tab.
  await secondPage
    .getByRole("button", {
      name: "Analytics Preferences",
    })
    .click();

  await expect(secondBanner).toBeVisible();

  // Both previously consenting documents must actually reload.
  await Promise.all([
    page.waitForEvent("load"),
    secondPage.waitForEvent("load"),
    secondBanner
      .getByRole("button", {
        name: "Reject optional analytics",
      })
      .click(),
  ]);

  await expect
    .poll(() => page.evaluate(() => performance.timeOrigin))
    .not.toBe(firstDocumentStart);

  await expect
    .poll(() => secondPage.evaluate(() => performance.timeOrigin))
    .not.toBe(secondDocumentStart);

  await expect(
    page.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();

  await expect(
    secondPage.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();

  expect(await readConsent(page)).toBe("denied");

  expect(await readConsent(secondPage)).toBe("denied");

  await expect(firstBanner).toBeHidden();
  await expect(secondBanner).toBeHidden();

  await expectNoAnalytics(page);
  await expectNoAnalytics(secondPage);

  const cookiesAfter = await context.cookies(origin);

  expect(cookiesAfter.filter(({ name }) => name.startsWith("pdv_"))).toEqual(
    [],
  );

  expect(cookiesAfter).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        name: "unrelated_cookie",
        value: "preserve-me",
      }),
    ]),
  );

  // Neither document should reinitialize analytics after withdrawal.
  expect(getAnalyticsRequests(network.blockedExternalRequests)).toHaveLength(2);

  await secondPage.close();
});
