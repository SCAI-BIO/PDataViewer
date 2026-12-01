import { expect, test } from "./fixtures";

test("loads the production application and displays the contact page", async ({
  page,
  network,
}) => {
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

  expect(network.apiRequests).toEqual([]);
  expect(network.blockedExternalRequests).toEqual([]);
});

test("loads homepage statistics through the shared API handlers", async ({
  page,
  network,
}) => {
  await page.goto("/#/");

  await page
    .getByRole("button", {
      name: "Reject optional analytics",
    })
    .click();

  const statistics = page.getByRole("region", {
    name: "PDataViewer at a glance",
  });

  await expect(statistics).toHaveAttribute("aria-busy", "false");

  await expect(statistics.getByRole("definition")).toHaveText([
    "2",
    "150",
    "2",
    "2",
  ]);

  await expect(statistics.getByText("Loading statistics...")).toBeHidden();

  expect(network.apiRequests).toEqual(
    expect.arrayContaining([
      "GET /api/cohorts/",
      "GET /api/cohorts/metadata",
      "GET /api/cdm/variables",
      "GET /api/cdm/modalities",
    ]),
  );

  expect(network.blockedExternalRequests).toEqual([]);
});
