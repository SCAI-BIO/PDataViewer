import { readFile } from "node:fs/promises";

import type { Page } from "@playwright/test";

import { mockLongitudinalData } from "../src/test/mocks/handlers";

import { expect, test } from "./fixtures";

async function openPage(page: Page, search = "") {
  await page.goto(`/#/longitudinal${search}`);

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(
    page.getByRole("heading", {
      name: "Longitudinal Measurement Availability",
      level: 1,
    }),
  ).toBeVisible();
}

async function selectVariable(page: Page, variable: string) {
  const input = page.getByRole("combobox", {
    name: "Variable",
    exact: true,
  });

  await expect(input).toBeEnabled();

  await input.fill(variable);

  await page
    .getByRole("option", {
      name: variable,
      exact: true,
    })
    .click();
}

test("loads the default longitudinal variable, exports the chart and supports changing the selection", async ({
  page,
  network,
}) => {
  await openPage(page);

  const variable = page.getByRole("combobox", {
    name: "Variable",
    exact: true,
  });

  const visualization = page.getByRole("region", {
    name: "Longitudinal visualization",
  });

  const figure = visualization.getByRole("figure");
  const svg = figure.locator("svg");
  const caption = figure.locator("figcaption");

  await expect(variable).toHaveValue("Study Visit");

  await expect(
    visualization.getByRole("heading", {
      name: "Measurement availability: Study Visit",
      exact: true,
    }),
  ).toBeVisible();

  await expect(visualization).toHaveAttribute("aria-busy", "false");

  await expect(svg).toBeVisible();

  await expect(caption).toContainText(
    "Retention percentage over time for Study A, Study B.",
  );

  await expect(caption).toContainText(
    "The dashed horizontal line marks 50% retention.",
  );

  expect(network.apiRequests).toEqual(
    expect.arrayContaining([
      "GET /api/longitudinal/",
      "GET /api/longitudinal/Study%20Visit",
    ]),
  );

  // Export the actual longitudinal chart.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    visualization.getByRole("button", { name: "Export SVG" }).click(),
  ]);

  expect(download.suggestedFilename()).toBe(
    "measurement-availability-study-visit.svg",
  );

  expect(await download.failure()).toBeNull();

  const exportedSvg = await readFile(await download.path(), "utf8");

  expect(exportedSvg).toMatch(/<svg[\s>]/);
  expect(exportedSvg).toContain("</svg>");
  expect(exportedSvg).toContain("<path");

  // Changing the selected variable requests new measurements.
  await selectVariable(page, "Age");

  await expect(variable).toHaveValue("Age");

  await expect(
    visualization.getByRole("heading", {
      name: "Measurement availability: Age",
      exact: true,
    }),
  ).toBeVisible();

  await expect(svg).toBeVisible();

  await expect(caption).toContainText("Measurement availability: Age.");

  expect(network.apiRequests).toContain("GET /api/longitudinal/Age");

  // Clearing the default selection must not restore it.
  await page
    .getByRole("button", {
      name: "Clear variable selection",
    })
    .click();

  await expect(variable).toHaveValue("");
  await expect(visualization).toBeHidden();

  // The user can explicitly select the default variable again.
  await selectVariable(page, "Study Visit");

  await expect(variable).toHaveValue("Study Visit");

  await expect(
    visualization.getByRole("heading", {
      name: "Measurement availability: Study Visit",
      exact: true,
    }),
  ).toBeVisible();

  await expect(svg).toBeVisible();
});

test.describe("responsive longitudinal comparison", () => {
  test.skip(({ isMobile }) => !isMobile, "Mobile comparison only");

  test("preserves cohort visibility preferences across viewport changes", async ({
    page,
  }) => {
    // Add a third synthetic cohort to exercise the mobile
    // comparison limit and Show all functionality.
    await page.route("**/api/longitudinal/Study%20Visit", async (route) => {
      await route.fulfill({
        json: [
          ...mockLongitudinalData,
          {
            months: 0,
            cohort: "Study C",
            patientCount: 45,
            totalPatientCount: 50,
          },
          {
            months: 12,
            cohort: "Study C",
            patientCount: 35,
            totalPatientCount: 50,
          },
        ],
      });
    });

    await openPage(page);

    const visualization = page.getByRole("region", {
      name: "Longitudinal visualization",
    });

    const figure = visualization.getByRole("figure");
    const svg = figure.locator("svg");
    const caption = figure.locator("figcaption");

    const legend = visualization.getByRole("list", {
      name: "Visible cohort series",
    });

    await expect(svg).toBeVisible();

    await expect(
      visualization.getByText("Comparing 2 of 3 cohorts"),
    ).toBeVisible();

    await expect(legend.getByRole("listitem")).toHaveText([
      "Study A",
      "Study B",
    ]);

    await expect(caption).toContainText(
      "Retention percentage over time for Study A, Study B.",
    );

    await visualization
      .getByText("Choose cohorts to compare", {
        exact: true,
      })
      .click();

    const studyA = visualization.getByRole("checkbox", {
      name: "Study A",
      exact: true,
    });

    const studyB = visualization.getByRole("checkbox", {
      name: "Study B",
      exact: true,
    });

    const studyC = visualization.getByRole("checkbox", {
      name: "Study C",
      exact: true,
    });

    await expect(studyA).toBeChecked();
    await expect(studyB).toBeChecked();
    await expect(studyC).not.toBeChecked();

    await visualization.getByRole("button", { name: "Show all" }).click();

    await expect(
      visualization.getByText("Comparing 3 of 3 cohorts"),
    ).toBeVisible();

    await expect(studyC).toBeChecked();

    await expect(legend.getByRole("listitem")).toHaveText([
      "Study A",
      "Study B",
      "Study C",
    ]);

    // Keep only Study C visible.
    await studyA.uncheck();
    await studyB.uncheck();

    await expect(
      visualization.getByText("Comparing 1 of 3 cohorts"),
    ).toBeVisible();

    await expect(studyC).toBeChecked();
    await expect(studyC).toBeDisabled();

    await expect(legend.getByRole("listitem")).toHaveText(["Study C"]);

    await expect(caption).toContainText(
      "Retention percentage over time for Study C.",
    );

    const mobileViewport = page.viewportSize();

    if (!mobileViewport) {
      throw new Error("Mobile viewport is not configured");
    }

    const mobileChartWidth = await svg.evaluate(
      (element) => element.getBoundingClientRect().width,
    );

    // Cross the application's 640px mobile breakpoint.
    await page.setViewportSize({
      width: 900,
      height: mobileViewport.height,
    });

    await expect(
      visualization.getByText("Choose cohorts to compare", {
        exact: true,
      }),
    ).toBeHidden();

    await expect(legend).toBeHidden();

    // All cohorts are visible outside the compact chart layout.
    await expect(caption).toContainText(
      "Retention percentage over time for Study A, Study B, Study C.",
    );

    await expect
      .poll(() =>
        svg.evaluate((element) => element.getBoundingClientRect().width),
      )
      .toBeGreaterThan(mobileChartWidth);

    // Restore the mobile viewport.
    await page.setViewportSize(mobileViewport);

    await expect(
      visualization.getByText("Comparing 1 of 3 cohorts"),
    ).toBeVisible();

    await expect(legend.getByRole("listitem")).toHaveText(["Study C"]);

    await expect(caption).toContainText(
      "Retention percentage over time for Study C.",
    );

    // Restore the default mobile cohort selection.
    await visualization
      .getByText("Choose cohorts to compare", {
        exact: true,
      })
      .click();

    await visualization
      .getByRole("button", {
        name: "Reset selection",
      })
      .click();

    await expect(studyA).toBeChecked();
    await expect(studyB).toBeChecked();
    await expect(studyC).not.toBeChecked();

    await expect(
      visualization.getByText("Comparing 2 of 3 cohorts"),
    ).toBeVisible();

    await expect(legend.getByRole("listitem")).toHaveText([
      "Study A",
      "Study B",
    ]);

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(1);
  });
});

test("restores the variable from links, reloads and browser history", async ({
  page,
  network,
}) => {
  await openPage(page, "?keep=1&variable=Age");
  const input = page.getByRole("combobox", { name: "Variable", exact: true });
  await expect(input).toHaveValue("Age");
  await expect(
    page.getByRole("heading", { name: "Measurement availability: Age" }),
  ).toBeVisible();
  expect(network.apiRequests).not.toContain("GET /api/longitudinal/Study%20Visit");

  await selectVariable(page, "Study Visit");
  await expect(page).toHaveURL("/#/longitudinal?keep=1&variable=Study+Visit");
  await page.reload();
  await expect(input).toHaveValue("Study Visit");

  await page.goBack();
  await expect(input).toHaveValue("Age");
  await page.goForward();
  await expect(input).toHaveValue("Study Visit");

  await page.getByRole("button", { name: "Clear variable selection" }).click();
  await expect(page).toHaveURL("/#/longitudinal?keep=1&variable=");
  await page.reload();
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue("");
});
