import { expect, test } from "@playwright/test";

test("loads the production application and displays the contact page", async ({
  page,
  context,
  baseURL,
}) => {
  const origin = new URL(baseURL ?? "http://127.0.0.1:4173").origin;

  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());

    if (
      url.origin !== origin ||
      url.pathname === "/api" ||
      url.pathname.startsWith("/api/")
    ) {
      await route.abort();
      return;
    }

    await route.continue();
  });

  await page.goto("/#/contact-us");

  await expect(
    page.getByRole("heading", {
      name: "Meet the Team",
      level: 1,
    }),
  ).toBeVisible();

  await expect(
    page.getByRole("link", {
      name: "PDataViewer home",
    }),
  ).toBeVisible();

  const consent = page.getByRole("region", {
    name: "Optional analytics",
  });

  await expect(consent).toBeVisible();

  await consent
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  await expect(consent).toBeHidden();

  await expect(
    page.getByRole("region", {
      name: "PDataViewer team",
    }),
  ).toBeVisible();
});
