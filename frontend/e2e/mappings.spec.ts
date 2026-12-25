import type { Locator, Page } from "@playwright/test";

import type { ChordDiagramData } from "../src/features/mappings/types";

import { expect, test } from "./fixtures";

async function openPage(page: Page) {
  await page.goto("/#/mappings");

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(
    page.getByRole("heading", {
      name: "Variable Mappings",
      level: 1,
    }),
  ).toBeVisible();
}

async function expectUnclippedDiagram(svg: Locator) {
  await expect(svg).toBeVisible();

  await expect(svg).not.toHaveAttribute("viewBox", "-450 -450 900 900");

  // Verify that the measured SVG content fits inside its viewBox.
  await expect
    .poll(() =>
      svg.evaluate((element) => {
        if (!(element instanceof SVGSVGElement)) {
          throw new Error("Expected an SVG element");
        }

        const content = element.querySelector(":scope > g");

        if (!(content instanceof SVGGraphicsElement)) {
          throw new Error("SVG diagram content is unavailable");
        }

        const bounds = content.getBBox();
        const viewBox = element.viewBox.baseVal;

        return Math.min(
          bounds.x - viewBox.x,
          bounds.y - viewBox.y,
          viewBox.x + viewBox.width - bounds.x - bounds.width,
          viewBox.y + viewBox.height - bounds.y - bounds.height,
        );
      }),
    )
    .toBeGreaterThanOrEqual(-1);
}

function createPaginatedMappings(): ChordDiagramData {
  const links = Array.from({ length: 21 }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");

    return {
      source: { name: `Variable A ${number}`, group: "Study A" },
      target: { name: `Variable B ${number}`, group: "Study B" },
    };
  });

  return {
    nodes: links.flatMap(({ source, target }) => [source, target]),
    links,
  };
}

test("renders mappings, supports accessible variable selection and switches modalities", async ({
  page,
  network,
}) => {
  await openPage(page);

  const modalities = page.getByRole("group", {
    name: "Select a mapping modality",
  });

  const demographics = modalities.getByRole("button", {
    name: "Demographics",
    exact: true,
  });

  const clinical = modalities.getByRole("button", {
    name: "Clinical",
    exact: true,
  });

  const visualization = page.getByRole("region", {
    name: "Variable mapping visualization",
  });

  const svg = visualization.getByRole("figure").locator("svg");

  await expect(visualization).toBeHidden();

  await expect(demographics).toHaveAttribute("aria-pressed", "false");

  await demographics.click();

  await expect(demographics).toHaveAttribute("aria-pressed", "true");

  await expect(
    page.getByRole("heading", {
      name: "Demographics mappings",
      exact: true,
    }),
  ).toBeVisible();

  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  await expectUnclippedDiagram(svg);

  await expect(svg).toHaveAccessibleName("Demographics variable mappings");

  const bands = svg.locator(".group-highlight > path");
  const ribbons = svg.locator(".mapping-ribbons > path");

  await expect(bands).toHaveCount(2);
  await expect(ribbons).toHaveCount(1);

  await expect(ribbons).toHaveAttribute("d", /^M/);
  await expect(ribbons).toHaveAttribute("fill", "#0066cc");

  await expect(svg.locator(".variable-labels > text")).toHaveText([
    "Age",
    "Enrollment age",
  ]);

  await expect(
    page.getByRole("navigation", {
      name: "Mapping diagram pagination",
    }),
  ).toBeHidden();

  // Use the accessible alternative to direct SVG interaction.
  await visualization
    .getByText("Browse variables (2)", { exact: true })
    .click();

  const age = visualization.getByRole("button", {
    name: /^Age\s*Study A$/,
  });

  await expect(age).toHaveAttribute("aria-pressed", "false");

  await age.click();

  const panel = page.getByRole("complementary", {
    name: "Mappings for Age (Study A)",
  });

  await expect(panel).toBeVisible();

  await expect(age).toHaveAttribute("aria-pressed", "true");

  await expect(
    panel.getByText("1 mapped variable", { exact: true }),
  ).toBeVisible();

  await expect(
    panel.getByText("Enrollment age", { exact: true }),
  ).toBeVisible();

  await expect(panel.getByRole("listitem")).toHaveCount(1);

  await expect(ribbons).toHaveAttribute("fill", "#000000");

  await panel.getByRole("button", { name: "Close" }).click();

  await expect(panel).toBeHidden();

  await expect(age).toHaveAttribute("aria-pressed", "false");

  await expect(ribbons).toHaveAttribute("fill", "#0066cc");

  // Clinical has no mappings in the shared fixture.
  await clinical.click();

  await expect(clinical).toHaveAttribute("aria-pressed", "true");

  await expect(demographics).toHaveAttribute("aria-pressed", "false");

  await expect(
    page.getByText("No mappings available", { exact: true }),
  ).toBeVisible();

  await expect(visualization).toBeHidden();

  // Returning to Demographics restores its diagram.
  await demographics.click();

  await expectUnclippedDiagram(svg);
  await expect(ribbons).toHaveCount(1);

  await expect(
    visualization.getByRole("button", {
      name: /^Age\s*Study A$/,
    }),
  ).toBeHidden();

  expect(network.apiRequests).toEqual(
    expect.arrayContaining([
      "GET /api/cdm/modalities",
      "GET /api/visualization/chords/?modality=Demographics",
      "GET /api/visualization/chords/?modality=Clinical",
    ]),
  );
});

test("paginates dense mapping diagrams without losing connected variables", async ({
  page,
}) => {
  await page.route(
    (url) =>
      url.pathname === "/api/visualization/chords/" &&
      url.searchParams.get("modality") === "Demographics",
    async (route) => {
      await route.fulfill({
        json: createPaginatedMappings(),
      });
    },
  );

  await openPage(page);

  const demographics = page.getByRole("button", {
    name: "Demographics",
    exact: true,
  });

  await demographics.click();

  const pagination = page.getByRole("navigation", {
    name: "Mapping diagram pagination",
  });

  const previous = pagination.getByRole("button", {
    name: "Previous diagram",
  });

  const next = pagination.getByRole("button", {
    name: "Next diagram",
  });

  const visualization = page.getByRole("region", {
    name: "Variable mapping visualization",
  });

  const svg = visualization.getByRole("figure").locator("svg");

  const labels = svg.locator(".variable-labels > text");
  const ribbons = svg.locator(".mapping-ribbons > path");

  await expect(pagination.getByText("Page 1 of 2")).toBeVisible();

  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();

  await expect(labels).toHaveCount(40);
  await expect(ribbons).toHaveCount(20);

  await expect(labels.filter({ hasText: /^Variable A 01$/ })).toHaveCount(1);

  await expect(labels.filter({ hasText: /^Variable A 21$/ })).toHaveCount(0);

  await page.evaluate(async () => {
    await document.fonts.ready;
  });

  await expectUnclippedDiagram(svg);

  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(1);

  await next.click();
  await expect(page).toHaveURL("/#/mappings?modality=Demographics&page=2");
  await page.reload();

  await expect(pagination.getByText("Page 2 of 2")).toBeVisible();

  await expect(previous).toBeEnabled();
  await expect(next).toBeDisabled();

  await expect(labels).toHaveText(["Variable A 21", "Variable B 21"]);

  await expect(ribbons).toHaveCount(1);

  await expectUnclippedDiagram(svg);

  await visualization
    .getByText("Browse variables (2)", { exact: true })
    .click();

  await visualization
    .getByRole("button", {
      name: /^Variable A 21\s*Study A$/,
    })
    .click();

  const panel = page.getByRole("complementary", {
    name: "Mappings for Variable A 21 (Study A)",
  });

  await expect(panel).toBeVisible();

  await expect(panel.getByText("Variable B 21", { exact: true })).toBeVisible();

  await panel.getByRole("button", { name: "Close" }).click();

  await previous.click();
  await expect(page).toHaveURL("/#/mappings?modality=Demographics");

  await expect(pagination.getByText("Page 1 of 2")).toBeVisible();

  await expect(labels).toHaveCount(40);
  await expect(ribbons).toHaveCount(20);

  // The new diagram must have its own variable browser.
  await expect(
    visualization.getByText("Browse variables (40)", {
      exact: true,
    }),
  ).toBeVisible();

  await expect(panel).toBeHidden();

  await next.click();

  await expect(pagination.getByText("Page 2 of 2")).toBeVisible();

  // Changing modalities resets pagination.
  await page
    .getByRole("button", {
      name: "Clinical",
      exact: true,
    })
    .click();

  await expect(
    page.getByText("No mappings available", { exact: true }),
  ).toBeVisible();

  await expect(pagination).toBeHidden();
  await expect(page).toHaveURL("/#/mappings?modality=Clinical");

  await demographics.click();

  await expect(pagination.getByText("Page 1 of 2")).toBeVisible();

  await expect(previous).toBeDisabled();
  await expect(labels).toHaveCount(40);
  await expect(ribbons).toHaveCount(20);
});

test.describe("desktop chord interactions", () => {
  test.skip(({ isMobile }) => isMobile, "Desktop pointer interaction only");

  test("highlights mappings through real SVG pointer interactions", async ({
    page,
  }) => {
    await openPage(page);

    await page
      .getByRole("button", {
        name: "Demographics",
        exact: true,
      })
      .click();

    const visualization = page.getByRole("region", {
      name: "Variable mapping visualization",
    });

    const svg = visualization.getByRole("figure").locator("svg");

    const age = svg
      .locator(".variable-labels > text")
      .filter({ hasText: /^Age$/ });

    const ribbon = svg.locator(".mapping-ribbons > path");

    const panel = page.getByRole("complementary", {
      name: "Mappings for Age (Study A)",
    });

    await expect(age).toBeVisible();

    await expect(ribbon).toHaveAttribute("fill", "#0066cc");

    await age.hover();

    await expect(age).toHaveAttribute("font-weight", "700");
    await expect(ribbon).toHaveAttribute("fill", "#000000");

    await expect(panel).toBeHidden();

    // Hover alone must not select the variable.
    await page.mouse.move(0, 0);

    await expect(age).toHaveAttribute("font-weight", "400");
    await expect(ribbon).toHaveAttribute("fill", "#0066cc");

    await age.click();

    await expect(panel).toBeVisible();

    await page.mouse.move(0, 0);

    // Selection persists when the pointer leaves the variable.
    await expect(panel).toBeVisible();
    await expect(age).toHaveAttribute("font-weight", "700");
    await expect(ribbon).toHaveAttribute("fill", "#000000");

    await panel.getByRole("button", { name: "Close" }).click();

    await expect(panel).toBeHidden();
    await expect(age).toHaveAttribute("font-weight", "400");
    await expect(ribbon).toHaveAttribute("fill", "#0066cc");
  });
});
