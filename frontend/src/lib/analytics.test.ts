// @vitest-environment jsdom

import { afterEach, expect, it, vi } from "vitest";

const MEASUREMENT_ID = "G-RWW9930KEG";
const DISABLE_KEY = `ga-disable-${MEASUREMENT_ID}`;

const DENIED_CONSENT = {
  analytics_storage: "denied",
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
};

const GRANTED_CONSENT = {
  ...DENIED_CONSENT,
  analytics_storage: "granted",
};

async function setup() {
  vi.resetModules();

  vi.stubGlobal("dataLayer", undefined);
  vi.stubGlobal("gtag", undefined);
  vi.stubGlobal(DISABLE_KEY, undefined);

  const appendScript = vi
    .spyOn(document.head, "appendChild")
    .mockImplementation((node) => node);

  const analytics = await import("./analytics");

  return { analytics, appendScript };
}

afterEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");

  for (const name of ["pdv_ga", "pdv_ga_session", "_ga", "session"]) {
    document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
});

it("parses valid consent choices and rejects unknown values", async () => {
  const { analytics } = await setup();

  expect(
    ["granted", "denied", null, "", "invalid", "GRANTED"].map((value) =>
      analytics.parseStoredConsent(value),
    ),
  ).toEqual(["granted", "denied", null, null, null, null]);
});

it("persists and retrieves analytics consent", async () => {
  const { analytics } = await setup();

  expect(analytics.readAnalyticsConsent()).toBeNull();

  analytics.saveAnalyticsConsent("granted");

  expect(analytics.readAnalyticsConsent()).toBe("granted");

  expect(window.localStorage.getItem(analytics.CONSENT_STORAGE_KEY)).toBe(
    "granted",
  );

  analytics.saveAnalyticsConsent("denied");

  expect(analytics.readAnalyticsConsent()).toBe("denied");

  window.localStorage.setItem(analytics.CONSENT_STORAGE_KEY, "invalid");

  expect(analytics.readAnalyticsConsent()).toBeNull();
});

it("handles unavailable browser storage", async () => {
  const { analytics } = await setup();

  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Storage unavailable");
  });

  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage unavailable");
  });

  expect(analytics.readAnalyticsConsent()).toBeNull();

  expect(() => analytics.saveAnalyticsConsent("granted")).not.toThrow();
});

it("does not track page views before analytics initialization", async () => {
  const { analytics, appendScript } = await setup();

  analytics.trackPageView("/cohorts");

  expect(window.dataLayer).toBeUndefined();
  expect(window.gtag).toBeUndefined();
  expect(appendScript).not.toHaveBeenCalled();
});

it("initializes analytics with privacy-preserving configuration", async () => {
  const { analytics, appendScript } = await setup();

  window.history.replaceState(
    null,
    "",
    "/viewer/?private=value#/plot-longitudinal?cohort=Study+A&variables=Age",
  );

  vi.spyOn(document, "referrer", "get").mockReturnValue(
    "https://example.test/research?private=value#details",
  );

  analytics.enableAnalytics("/plot-longitudinal");

  expect(window).toHaveProperty(DISABLE_KEY, false);

  expect(window.dataLayer).toEqual([
    ["consent", "default", DENIED_CONSENT],
    ["consent", "update", GRANTED_CONSENT],
    ["js", expect.any(Date)],
    [
      "config",
      MEASUREMENT_ID,
      {
        send_page_view: false,
        cookie_prefix: "pdv",
        cookie_domain: "none",
        cookie_expires: 30 * 24 * 60 * 60,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        page_location: `${window.location.origin}/viewer/#/plot-longitudinal`,
        page_title: "Variable-specific Follow-up | PDataViewer",
        page_referrer: "https://example.test",
      },
    ],
  ]);

  expect(appendScript).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      id: "pdataviewer-ga4",
      async: true,
      src: `https://www.googletagmanager.com/gtag/js?id=${MEASUREMENT_ID}`,
    }),
  );

  expect(document.getElementById("pdataviewer-ga4")).not.toBeInTheDocument();
});

it("initializes only once and preserves existing data layer entries", async () => {
  const { analytics, appendScript } = await setup();

  window.dataLayer = [["existing"]];

  analytics.enableAnalytics("/");
  analytics.enableAnalytics("/cohorts");

  expect(appendScript).toHaveBeenCalledTimes(1);
  expect(window.dataLayer).toHaveLength(5);
  expect(window.dataLayer[0]).toEqual(["existing"]);
});

it.each(["", "invalid-referrer"])(
  "omits unavailable or invalid referrers: %s",
  async (referrer) => {
    const { analytics } = await setup();

    vi.spyOn(document, "referrer", "get").mockReturnValue(referrer);

    analytics.enableAnalytics("/");

    expect(window.dataLayer).toContainEqual([
      "config",
      MEASUREMENT_ID,
      expect.objectContaining({
        page_referrer: "",
      }),
    ]);
  },
);

it("tracks application routes without including research parameters", async () => {
  const { analytics } = await setup();

  window.history.replaceState(
    null,
    "",
    "/viewer/?private=value#/plot-longitudinal?cohort=Study+A&variables=Age",
  );

  analytics.enableAnalytics("/");

  const pages = [
    { pathname: "/", title: "Home" },
    { pathname: "/cohorts", title: "Cohorts" },
    { pathname: "/biomarkers", title: "Biomarkers" },
    { pathname: "/study-picker", title: "Study Picker" },
    { pathname: "/mappings", title: "Mappings" },
    { pathname: "/longitudinal", title: "Longitudinal" },
    {
      pathname: "/plot-longitudinal",
      title: "Variable-specific Follow-up",
    },
    { pathname: "/contact-us", title: "Contact Us" },
    { pathname: "/races", title: "Race Distribution" },
    { pathname: "/unknown", title: "PDataViewer" },
  ];

  for (const { pathname, title } of pages) {
    analytics.trackPageView(pathname);

    const page_location = `${window.location.origin}/viewer/#${pathname}`;

    const page_title = `${title} | PDataViewer`;

    expect(window.dataLayer?.slice(-2)).toEqual([
      [
        "config",
        MEASUREMENT_ID,
        {
          update: true,
          page_location,
          page_title,
        },
      ],
      [
        "event",
        "page_view",
        {
          send_to: MEASUREMENT_ID,
          page_title,
          page_location,
        },
      ],
    ]);
  }
});

it("disables analytics and removes only PDataViewer analytics cookies", async () => {
  const { analytics } = await setup();

  analytics.enableAnalytics("/");

  document.cookie = "pdv_ga=analytics; Path=/";
  document.cookie = "pdv_ga_session=analytics-session; Path=/";
  document.cookie = "_ga=other-analytics; Path=/";
  document.cookie = "session=application-session; Path=/";

  analytics.disableAnalytics();

  expect(window).toHaveProperty(DISABLE_KEY, true);

  expect(window.dataLayer?.at(-1)).toEqual([
    "consent",
    "update",
    DENIED_CONSENT,
  ]);

  const cookies = document.cookie.split("; ");

  expect(cookies).not.toContain("pdv_ga=analytics");
  expect(cookies).not.toContain("pdv_ga_session=analytics-session");

  expect(cookies).toContain("_ga=other-analytics");
  expect(cookies).toContain("session=application-session");
});

it("supports disabling analytics before initialization", async () => {
  const { analytics, appendScript } = await setup();

  analytics.disableAnalytics();

  expect(window).toHaveProperty(DISABLE_KEY, true);
  expect(window.dataLayer).toBeUndefined();
  expect(appendScript).not.toHaveBeenCalled();
});
