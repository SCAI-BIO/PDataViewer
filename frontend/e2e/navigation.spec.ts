import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

const HOME_HEADING = "Explore Parkinson's disease cohort data";

async function openPage(page: Page, path = "/") {
  await page.goto(`/#${path}`);

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();
}

async function expectNoHorizontalOverflow(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);
}

test.describe("desktop navigation", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop navigation only");

  test("displays desktop navigation and highlights the active route", async ({
    page,
  }) => {
    await openPage(page);

    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
    });

    await expect(navigation).toBeVisible();

    await expect(
      page.getByRole("button", { name: "Navigation menu" }),
    ).toBeHidden();

    await expect(navigation.getByRole("link")).toHaveText([
      "Cohorts",
      "Biomarkers",
      "Study Picker",
      "Longitudinal",
      "Mappings",
      "Race",
      "Contact Us",
    ]);

    const cohorts = navigation.getByRole("link", {
      name: "Cohorts",
      exact: true,
    });

    await cohorts.click();

    await expect(page).toHaveURL(/#\/cohorts$/);

    await expect(
      page.getByRole("heading", {
        name: "Cohort Studies",
        level: 1,
      }),
    ).toBeVisible();

    await expect(cohorts).toHaveAttribute("aria-current", "page");

    await expect(
      page.getByRole("table", {
        name: "Cohort study comparison",
      }),
    ).toBeVisible();

    await expectNoHorizontalOverflow(page);

    const biomarkers = navigation.getByRole("link", {
      name: "Biomarkers",
      exact: true,
    });

    await biomarkers.click();

    await expect(page).toHaveURL(/#\/biomarkers$/);

    await expect(
      page.getByRole("heading", {
        name: "Biomarkers",
        level: 1,
      }),
    ).toBeVisible();

    await expect(biomarkers).toHaveAttribute("aria-current", "page");

    await expect(cohorts).not.toHaveAttribute("aria-current", "page");
  });
});

test.describe("mobile navigation", () => {
  test.skip(({ isMobile }) => !isMobile, "Mobile navigation only");

  test("displays the mobile menu and navigates to the selected feature", async ({
    page,
  }) => {
    await openPage(page);

    await expect(
      page.getByRole("navigation", {
        name: "Main navigation",
      }),
    ).toBeHidden();

    const trigger = page.getByRole("button", {
      name: "Navigation menu",
    });

    await expect(trigger).toBeVisible();

    await trigger.click();

    const menu = page.getByRole("menu", {
      name: "Main navigation",
    });

    await expect(menu).toBeVisible();

    await expect(trigger).toHaveAttribute("aria-expanded", "true");

    await expect(menu.getByRole("menuitem")).toHaveText([
      "Home",
      "Cohorts",
      "Biomarkers",
      "Study Picker",
      "Longitudinal",
      "Mappings",
      "Race",
      "Contact Us",
    ]);

    await expect(
      menu.getByRole("menuitem", { name: "Home", exact: true }),
    ).toHaveAttribute("aria-current", "page");

    await menu
      .getByRole("menuitem", {
        name: "Cohorts",
        exact: true,
      })
      .click();

    await expect(page).toHaveURL(/#\/cohorts$/);

    await expect(
      page.getByRole("heading", {
        name: "Cohort Studies",
        level: 1,
      }),
    ).toBeVisible();

    await expect(menu).toBeHidden();

    await expect(trigger).toHaveAttribute("aria-expanded", "false");

    const overview = page.getByRole("region", {
      name: "Cohort overview",
    });

    await expect(overview).toBeVisible();

    await expect(
      overview.getByRole("button", {
        name: "Compare in table",
      }),
    ).toBeVisible();

    await expect(
      page.getByRole("table", {
        name: "Cohort study comparison",
      }),
    ).toBeHidden();

    await expectNoHorizontalOverflow(page);

    await trigger.click();

    await expect(
      menu.getByRole("menuitem", {
        name: "Cohorts",
        exact: true,
      }),
    ).toHaveAttribute("aria-current", "page");

    await menu
      .getByRole("menuitem", {
        name: "Home",
        exact: true,
      })
      .click();

    await expect(page).toHaveURL(/#\/$/);

    await expect(
      page.getByRole("heading", {
        name: HOME_HEADING,
        level: 1,
      }),
    ).toBeVisible();

    await expect(menu).toBeHidden();
  });
});

test("supports browser history and returning home", async ({ page }) => {
  await openPage(page);

  await page.getByRole("link", { name: "Browse cohorts" }).click();

  await expect(page).toHaveURL(/#\/cohorts$/);

  await expect(
    page.getByRole("heading", {
      name: "Cohort Studies",
      level: 1,
    }),
  ).toBeVisible();

  await page
    .getByRole("navigation", { name: "About links" })
    .getByRole("link", { name: "Contact Us" })
    .click();

  await expect(page).toHaveURL(/#\/contact-us$/);

  await expect(
    page.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();

  await expectNoHorizontalOverflow(page);

  await page.goBack();

  await expect(page).toHaveURL(/#\/cohorts$/);

  await expect(
    page.getByRole("heading", {
      name: "Cohort Studies",
      level: 1,
    }),
  ).toBeVisible();

  await page.goForward();

  await expect(page).toHaveURL(/#\/contact-us$/);

  await expect(
    page.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();

  await page.getByRole("link", { name: "PDataViewer home" }).click();

  await expect(page).toHaveURL(/#\/$/);

  await expect(
    page.getByRole("heading", {
      name: HOME_HEADING,
      level: 1,
    }),
  ).toBeVisible();

  await expect(
    page.getByRole("region", {
      name: "PDataViewer at a glance",
    }),
  ).toHaveAttribute("aria-busy", "false");

  await expectNoHorizontalOverflow(page);
});

test("preserves direct follow-up URLs and selected variables after reload", async ({
  page,
}) => {
  const path =
    "/plot-longitudinal?cohort=Study+A&variables=Age&variables=Study+Visit";

  await openPage(page, path);

  const information = page.getByRole("region", {
    name: "Selected study information",
  });

  const results = page.getByRole("region", {
    name: "Longitudinal measurement results",
  });

  await expect(
    page.getByRole("heading", {
      name: "Measurement Availability by Variable",
      level: 1,
    }),
  ).toBeVisible();

  await expect(information.getByText("Study A", { exact: true })).toBeVisible();

  await information.getByText("Selected variables (2)").click();

  await expect(information.getByRole("listitem")).toHaveText([
    "Age",
    "Study Visit",
  ]);

  await expect(
    results.getByRole("heading", {
      name: "Measurement availability — Study A",
    }),
  ).toBeVisible();

  const directUrl = page.url();

  expect(new URL(directUrl).hash).toBe(`#${path}`);

  await page.reload();

  await expect(page).toHaveURL(directUrl);

  await expect(information.getByText("Study A", { exact: true })).toBeVisible();

  await information.getByText("Selected variables (2)").click();

  await expect(information.getByRole("listitem")).toHaveText([
    "Age",
    "Study Visit",
  ]);

  await expect(
    results.getByRole("heading", {
      name: "Measurement availability — Study A",
    }),
  ).toBeVisible();

  await expect(
    page.getByRole("region", {
      name: "Optional analytics",
    }),
  ).toBeHidden();

  await expectNoHorizontalOverflow(page);
});

test("redirects unknown routes to the homepage", async ({ page }) => {
  await openPage(page, "/unknown-route");

  await expect(page).toHaveURL(/#\/$/);

  await expect(
    page.getByRole("heading", {
      name: HOME_HEADING,
      level: 1,
    }),
  ).toBeVisible();

  await expect(
    page.getByRole("region", {
      name: "PDataViewer at a glance",
    }),
  ).toHaveAttribute("aria-busy", "false");

  await expectNoHorizontalOverflow(page);
});
