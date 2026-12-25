import type { Page } from "@playwright/test";

import { expect, test } from "./fixtures";

async function selectVariable(page: Page, variable: string) {
  const input = page.getByRole("combobox", {
    name: "Variables of interest",
  });

  await expect(input).toBeEnabled();

  await input.fill(variable);

  await page
    .getByRole("option", {
      name: variable,
      exact: true,
    })
    .click();

  await input.press("Escape");
}

test.beforeEach(async ({ page }) => {
  await page.goto("/#/study-picker");

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(
    page.getByRole("heading", {
      name: "Study Picker",
      level: 1,
    }),
  ).toBeVisible();

  await expect(
    page.getByRole("combobox", {
      name: "Variables of interest",
    }),
  ).toBeEnabled();
});

test("ranks selected variables and opens cohort-specific longitudinal measurements", async ({
  page,
  network,
}) => {
  const rankButton = page.getByRole("button", {
    name: "Rank cohorts",
  });

  const results = page.getByRole("region", {
    name: "Cohort ranking results",
  });

  await expect(rankButton).toBeDisabled();
  await expect(results).toBeHidden();

  await selectVariable(page, "Age");
  await selectVariable(page, "Motor score");

  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(rankButton).toBeEnabled();

  const draft = "/#/study-picker?variables=Age&variables=Motor+score";
  await expect(page).toHaveURL(draft);
  await page.reload();
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(rankButton).toBeEnabled();
  expect(network.apiRequests).not.toContain("POST /api/study-picker/rank");

  // Verify that the actual browser submits the selected variables.
  const [rankingRequest] = await Promise.all([
    page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        new URL(request.url()).pathname === "/api/study-picker/rank",
    ),
    rankButton.click(),
  ]);

  const submittedVariables: unknown = rankingRequest.postDataJSON();

  expect(submittedVariables).toEqual(["Age", "Motor score"]);

  await expect(results).toBeVisible();
  await expect(page).toHaveURL(`${draft}&ranked=1`);
  await page.reload();
  await expect(results).toBeVisible();

  await expect(
    results
      .getByText("2/2 (100.0%)", { exact: true })
      .filter({ visible: true }),
  ).toBeVisible();

  await expect(
    results.getByText("1/2 (50.0%)", { exact: true }).filter({ visible: true }),
  ).toBeVisible();

  const studyA = results.getByRole("link", {
    name: "View longitudinal measurement availability for Study A (opens in a new tab)",
  });

  const studyB = results.getByRole("link", {
    name: "View longitudinal measurement availability for Study B (opens in a new tab)",
  });

  await expect(studyA).toHaveAttribute(
    "href",
    /#\/plot-longitudinal\?cohort=Study\+A&variables=Age&variables=Motor\+score$/,
  );

  // Study B is missing Motor score. Only Age should be passed.
  await expect(studyB).toHaveAttribute(
    "href",
    /#\/plot-longitudinal\?cohort=Study\+B&variables=Age$/,
  );

  await expect(studyB).toHaveAttribute("target", "_blank");

  await expect(studyB).toHaveAttribute("rel", "noopener noreferrer");

  // Open the actual new browser tab.
  const [followUpPage] = await Promise.all([
    page.waitForEvent("popup"),
    studyB.click(),
  ]);

  await expect(followUpPage).toHaveURL(
    /#\/plot-longitudinal\?cohort=Study\+B&variables=Age$/,
  );

  await expect(
    followUpPage.getByRole("heading", {
      name: "Measurement Availability by Variable",
      level: 1,
    }),
  ).toBeVisible();

  const information = followUpPage.getByRole("region", {
    name: "Selected study information",
  });

  await expect(information.getByText("Study B", { exact: true })).toBeVisible();

  await information.getByText("Selected variables (1)").click();

  await expect(information.getByRole("listitem")).toHaveText(["Age"]);

  const measurements = followUpPage.getByRole("region", {
    name: "Longitudinal measurement results",
  });

  await expect(
    measurements.getByRole("heading", {
      name: "Measurement availability — Study B",
    }),
  ).toBeVisible();

  await expect(measurements.getByRole("figure").locator("svg")).toBeVisible();

  expect(network.apiRequests).toContain("GET /api/longitudinal/Age/Study%20B");

  expect(network.apiRequests).not.toContain(
    "GET /api/longitudinal/Motor%20score/Study%20B",
  );

  await followUpPage.close();

  // The original research selection remains available.
  await expect(page).toHaveURL(`${draft}&ranked=1`);
  await expect(results).toBeVisible();
  await expect(page.getByText("2 selected")).toBeVisible();

  // Editing the selection invalidates the previous rankings.
  await page.getByRole("button", { name: "Remove Motor score" }).click();

  await expect(results).toBeHidden();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(page).toHaveURL("/#/study-picker?variables=Age");

  await rankButton.click();

  await expect(
    results
      .getByText("1/1 (100.0%)", { exact: true })
      .filter({ visible: true }),
  ).toHaveCount(2);

  await page.getByRole("button", { name: "Clear all" }).click();

  await expect(rankButton).toBeDisabled();
  await expect(results).toBeHidden();
});

test("Back skips draft edits and restores the previous ranking", async ({
  page,
}) => {
  const rank = page.getByRole("button", { name: "Rank cohorts" });
  const results = page.getByRole("region", { name: "Cohort ranking results" });

  await selectVariable(page, "Age");
  await rank.click();
  await expect(results).toBeVisible();

  await selectVariable(page, "Motor score");
  await page.getByRole("button", { name: "Remove Age" }).click();
  await expect(results).toBeHidden();
  await rank.click();
  await expect(results).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL("/#/study-picker?variables=Age&ranked=1");
  await expect(results).toBeVisible();

  await page.goForward();
  await expect(page).toHaveURL("/#/study-picker?variables=Motor+score&ranked=1");
  await expect(results).toBeVisible();
});

test.describe("mobile ranking comparison", () => {
  test.skip(({ isMobile }) => !isMobile, "Mobile comparison only");

  test("compares ranked cohorts using cards and the responsive table", async ({
    page,
  }) => {
    await selectVariable(page, "Age");
    await selectVariable(page, "Motor score");

    await page.getByRole("button", { name: "Rank cohorts" }).click();

    const results = page.getByRole("region", {
      name: "Ranked cohorts",
    });

    const cards = results.getByRole("article");

    const table = results.getByRole("table", {
      name: "Cohorts ranked by variable availability",
    });

    await expect(cards.getByRole("heading", { level: 3 })).toHaveText([
      "Study A",
      "Study B",
    ]);

    await expect(table).toBeHidden();

    const studyA = cards.filter({
      has: page.getByRole("heading", {
        name: "Study A",
        exact: true,
      }),
    });

    const studyB = cards.filter({
      has: page.getByRole("heading", {
        name: "Study B",
        exact: true,
      }),
    });

    await expect(
      studyA.getByText("All selected variables found"),
    ).toBeVisible();

    await expect(studyB.getByText("Motor score", { exact: true })).toBeHidden();

    await studyB
      .getByText("Missing variables", {
        exact: true,
      })
      .click();

    await expect(
      studyB.getByText("Motor score", { exact: true }),
    ).toBeVisible();

    await results
      .getByRole("button", {
        name: "Compare in table",
      })
      .click();

    await expect(table).toBeVisible();
    await expect(cards).toHaveCount(0);

    const studyBRow = table.getByRole("row").filter({
      hasText: "Study B",
    });

    await expect(
      studyBRow.getByRole("cell", {
        name: "1/2 (50.0%)",
        exact: true,
      }),
    ).toBeVisible();

    await expect(
      studyBRow.getByRole("cell", {
        name: "Motor score",
        exact: true,
      }),
    ).toBeVisible();

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(1);

    await results.getByRole("button", { name: "Show cards" }).click();

    await expect(table).toBeHidden();

    await expect(cards.getByRole("heading", { level: 3 })).toHaveText([
      "Study A",
      "Study B",
    ]);

    await expect(page.getByText("2 selected")).toBeVisible();
  });
});
