import { readFile } from "node:fs/promises";

import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./fixtures";

async function openPage(page: Page) {
  await page.goto("/#/races");

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(
    page.getByRole("heading", {
      name: "Race Distribution",
      level: 1,
    }),
  ).toBeVisible();
}

async function selectCohort(page: Page, cohort: string) {
  const input = page.getByRole("combobox", {
    name: "Cohort",
    exact: true,
  });

  await expect(input).toBeEnabled();

  await input.fill(cohort);

  await page
    .getByRole("option", {
      name: cohort,
      exact: true,
    })
    .click();
}

async function getChartPaths(svg: Locator) {
  return svg
    .locator("path[d]")
    .evaluateAll((paths) => paths.map((path) => path.getAttribute("d")));
}

test("filters race distributions by cohort, updates the chart and exports an SVG", async ({
  page,
  network,
}) => {
  await openPage(page);

  const cohort = page.getByRole("combobox", {
    name: "Cohort",
    exact: true,
  });

  const distribution = page.getByRole("region", {
    name: "Selection distribution",
  });

  const breakdown = distribution.getByRole("list", {
    name: "Race selection breakdown",
  });

  const figure = distribution.getByRole("figure");
  const svg = figure.locator("svg");

  await expect(cohort).toHaveValue("");
  await expect(cohort).toHaveAttribute("placeholder", "All cohorts");

  await expect(svg).toBeVisible();

  await expect(distribution.getByText("125", { exact: true })).toBeVisible();

  await expect(
    distribution.getByText("Across 2 selected cohorts", { exact: true }),
  ).toBeVisible();

  await expect(breakdown.getByRole("listitem")).toHaveText([
    /White\s*76\.0%\s*95$/,
    /Asian\s*24\.0%\s*30$/,
  ]);

  await expect(
    distribution.getByText(
      "Shares are calculated from selected race responses, not unique participants.",
      { exact: true },
    ),
  ).toBeVisible();

  await expect.poll(() => svg.locator("path[d]").count()).toBeGreaterThan(0);

  const aggregatePaths = await getChartPaths(svg);

  expect(network.apiRequests).toEqual(
    expect.arrayContaining([
      "GET /api/races/cohorts",
      "GET /api/races/distribution?cohorts=Study+A&cohorts=Study+B",
    ]),
  );

  // Filter to Study A.
  await selectCohort(page, "Study A");
  await expect(page).toHaveURL("/#/races?cohort=Study+A");
  await page.reload();

  await expect(cohort).toHaveValue("Study A");

  await expect(distribution.getByText("80", { exact: true })).toBeVisible();

  await expect(
    distribution.getByText("Across 1 selected cohort", { exact: true }),
  ).toBeVisible();

  await expect(breakdown.getByRole("listitem")).toHaveText([
    /White\s*75\.0%\s*60$/,
    /Asian\s*25\.0%\s*20$/,
  ]);

  await expect(svg).toBeVisible();

  // The actual chart geometry must change after filtering.
  await expect.poll(() => getChartPaths(svg)).not.toEqual(aggregatePaths);

  expect(network.apiRequests).toContain(
    "GET /api/races/distribution?cohorts=Study+A",
  );

  // Switch directly to Study B.
  await selectCohort(page, "Study B");
  await expect(page).toHaveURL("/#/races?cohort=Study+B");
  await page.goBack();
  await expect(cohort).toHaveValue("Study A");
  await page.goForward();

  await expect(cohort).toHaveValue("Study B");

  await expect(distribution.getByText("45", { exact: true })).toBeVisible();

  await expect(breakdown.getByRole("listitem")).toHaveText([
    /White\s*77\.8%\s*35$/,
    /Asian\s*22\.2%\s*10$/,
  ]);

  await expect(svg).toBeVisible();

  expect(network.apiRequests).toContain(
    "GET /api/races/distribution?cohorts=Study+B",
  );

  // Export the filtered chart.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    distribution.getByRole("button", { name: "Export SVG" }).click(),
  ]);

  expect(download.suggestedFilename()).toBe("race-distribution.svg");

  expect(await download.failure()).toBeNull();

  const exportedSvg = await readFile(await download.path(), "utf8");

  expect(exportedSvg).toMatch(/<svg[\s>]/);
  expect(exportedSvg).toContain("</svg>");
  expect(exportedSvg).toContain("<path");

  // Clearing the filter restores the aggregate distribution.
  await page
    .getByRole("button", {
      name: "Clear cohort selection",
    })
    .click();

  await expect(cohort).toHaveValue("");

  await expect(distribution.getByText("125", { exact: true })).toBeVisible();

  await expect(
    distribution.getByText("Across 2 selected cohorts", { exact: true }),
  ).toBeVisible();

  await expect(breakdown.getByRole("listitem")).toHaveText([
    /White\s*76\.0%\s*95$/,
    /Asian\s*24\.0%\s*30$/,
  ]);

  await expect(svg).toBeVisible();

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
});

test("removes the previous chart when a cohort has no positive selections and restores it when the filter is cleared", async ({
  page,
}) => {
  // Override only Study B with a response containing
  // no positive race selections.
  await page.route(
    (url) =>
      url.pathname === "/api/races/distribution" &&
      url.searchParams.getAll("cohorts").length === 1 &&
      url.searchParams.get("cohorts") === "Study B",
    async (route) => {
      await route.fulfill({
        json: [
          {
            name: "White",
            value: 0,
            validCount: 0,
            unknownCount: 3,
            missingCount: 47,
          },
          {
            name: "Asian",
            value: 0,
            validCount: 0,
            unknownCount: 3,
            missingCount: 47,
          },
        ],
      });
    },
  );

  await openPage(page);

  const distribution = page.getByRole("region", {
    name: "Selection distribution",
  });

  const svg = distribution.getByRole("figure").locator("svg");

  const exportButton = distribution.getByRole("button", {
    name: "Export SVG",
  });

  const emptyState = distribution.getByText("No race selections found", {
    exact: true,
  });

  await expect(svg).toBeVisible();
  await expect(exportButton).toBeVisible();
  await expect(emptyState).toBeHidden();

  await selectCohort(page, "Study B");

  await expect(emptyState).toBeVisible();

  await expect(svg).toHaveCount(0);
  await expect(exportButton).toHaveCount(0);

  await expect(
    distribution.getByRole("list", {
      name: "Race selection breakdown",
    }),
  ).toHaveCount(0);

  // The empty response must not prevent further comparisons.
  await page
    .getByRole("button", {
      name: "Clear cohort selection",
    })
    .click();

  await expect(emptyState).toBeHidden();

  await expect(svg).toBeVisible();
  await expect(exportButton).toBeVisible();

  await expect(distribution.getByText("125", { exact: true })).toBeVisible();
});
