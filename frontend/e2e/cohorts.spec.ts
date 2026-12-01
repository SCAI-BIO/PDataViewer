import { expect, test } from "./fixtures";

test.beforeEach(async ({ page }) => {
  await page.goto("/#/cohorts");

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(
    page.getByRole("region", {
      name: "Cohort overview",
    }),
  ).toBeVisible();
});

test.describe("desktop cohort comparison", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop comparison only");

  test("sorts cohorts using the comparison table and exposes data access links", async ({
    page,
  }) => {
    const table = page.getByRole("table", {
      name: "Cohort study comparison",
    });

    const cohortNames = table.locator("tbody tr > td:first-child");

    const cohortHeader = table.getByRole("columnheader", {
      name: "Cohort",
      exact: true,
    });

    const participantsHeader = table.getByRole("columnheader", {
      name: "Participants",
      exact: true,
    });

    const sortButton = participantsHeader.getByRole("button");

    await expect(table).toBeVisible();

    await expect(cohortNames).toHaveText(["Study A", "Study B"]);

    await expect(cohortHeader).toHaveAttribute("aria-sort", "ascending");

    await sortButton.click();

    await expect(cohortNames).toHaveText(["Study B", "Study A"]);

    await expect(participantsHeader).toHaveAttribute("aria-sort", "ascending");

    await sortButton.click();

    await expect(cohortNames).toHaveText(["Study A", "Study B"]);

    await expect(participantsHeader).toHaveAttribute("aria-sort", "descending");

    await expect(cohortHeader).not.toHaveAttribute("aria-sort");

    const accessLink = table.getByRole("link", {
      name: "Apply for data access to Study A",
      exact: true,
    });

    await expect(accessLink).toHaveAttribute(
      "href",
      "https://example.test/study-a",
    );

    await expect(accessLink).toHaveAttribute("target", "_blank");

    await expect(accessLink).toHaveAttribute("rel", "noopener noreferrer");

    await expect(
      table.getByRole("link", {
        name: "Apply for data access to Study B",
      }),
    ).toHaveCount(0);
  });
});

test.describe("mobile cohort comparison", () => {
  test.skip(({ isMobile }) => !isMobile, "Mobile comparison only");

  test("preserves sorting across cards and tables with horizontally scrollable comparisons", async ({
    page,
  }) => {
    const overview = page.getByRole("region", {
      name: "Cohort overview",
    });

    const cards = overview.getByRole("article");
    const cardNames = cards.getByRole("heading", {
      level: 2,
    });

    const table = overview.getByRole("table", {
      name: "Cohort study comparison",
    });

    const sortBy = overview.getByRole("combobox", {
      name: "Sort by",
    });

    await expect(cards).toHaveCount(2);

    await expect(cardNames).toHaveText(["Study A", "Study B"]);

    await expect(table).toBeHidden();

    // Expand and collapse a cohort's study details.
    const studyA = cards.filter({
      has: page.getByRole("heading", {
        name: "Study A",
        exact: true,
      }),
    });

    const details = studyA.getByText("Study details", {
      exact: true,
    });

    await expect(studyA.getByText("12 months")).toBeHidden();

    await details.click();

    await expect(studyA.getByText("12 months")).toBeVisible();

    await details.click();

    await expect(studyA.getByText("12 months")).toBeHidden();

    // Sort the cards by participant count.
    await sortBy.selectOption("participants");

    await expect(cardNames).toHaveText(["Study B", "Study A"]);

    // Switch to the table without losing sorting.
    await overview.getByRole("button", { name: "Compare in table" }).click();

    await expect(table).toBeVisible();
    await expect(cards).toHaveCount(0);

    const cohortNames = table.locator("tbody tr > td:first-child");

    await expect(cohortNames).toHaveText(["Study B", "Study A"]);

    await expect(
      table.getByRole("columnheader", {
        name: "Participants",
        exact: true,
      }),
    ).toHaveAttribute("aria-sort", "ascending");

    await expect(sortBy).toHaveValue("participants");

    // Verify that the table scrolls within its own container.
    const scrollRegion = overview.getByRole("region", {
      name: "Cohort comparison table",
    });

    await page.evaluate(async () => {
      await document.fonts.ready;
    });

    await expect
      .poll(() =>
        scrollRegion.evaluate(
          (element) => element.scrollWidth - element.clientWidth,
        ),
      )
      .toBeGreaterThan(0);

    const stickyHeader = table.getByRole("columnheader", {
      name: "Cohort",
      exact: true,
    });

    const initialLeft = await stickyHeader.evaluate(
      (element) => element.getBoundingClientRect().left,
    );

    await scrollRegion.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });

    await expect
      .poll(() => scrollRegion.evaluate((element) => element.scrollLeft))
      .toBeGreaterThan(0);

    // The cohort column must remain pinned during scrolling.
    await expect
      .poll(async () => {
        const currentLeft = await stickyHeader.evaluate(
          (element) => element.getBoundingClientRect().left,
        );

        return Math.abs(currentLeft - initialLeft);
      })
      .toBeLessThanOrEqual(1);

    // Horizontal scrolling must not overflow the entire page.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        ),
      )
      .toBeLessThanOrEqual(1);

    // Reverse sorting while the table is active.
    await overview
      .getByRole("button", {
        name: "Currently sorting ascending. Switch to descending.",
      })
      .click();

    await expect(cohortNames).toHaveText(["Study A", "Study B"]);

    await expect(
      table.getByRole("columnheader", {
        name: "Participants",
        exact: true,
      }),
    ).toHaveAttribute("aria-sort", "descending");

    // Returning to cards must preserve the new sort order.
    await overview.getByRole("button", { name: "Show cards" }).click();

    await expect(table).toBeHidden();

    await expect(cardNames).toHaveText(["Study A", "Study B"]);

    await expect(sortBy).toHaveValue("participants");

    await expect(
      overview.getByRole("button", {
        name: "Currently sorting descending. Switch to ascending.",
      }),
    ).toBeVisible();
  });
});
