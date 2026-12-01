import { test as base } from "@playwright/test";
import { getResponse } from "msw";

import { handlers, TEST_API_URL } from "../src/test/mocks/handlers";

interface NetworkLog {
  readonly apiRequests: string[];
  readonly unhandledApiRequests: string[];
  readonly blockedExternalRequests: string[];
}

interface TestFixtures {
  network: NetworkLog;
}

export const test = base.extend<TestFixtures>({
  network: [
    async ({ context, baseURL }, useFixture) => {
      if (!baseURL) {
        throw new Error("Playwright baseURL is not configured");
      }

      const origin = new URL(baseURL).origin;

      const network: NetworkLog = {
        apiRequests: [],
        unhandledApiRequests: [],
        blockedExternalRequests: [],
      };

      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());

        // Prevent requests to analytics and other external services.
        if (url.origin !== origin) {
          network.blockedExternalRequests.push(url.href);

          await route.abort();
          return;
        }

        // Allow the application and its static assets to load normally.
        const isApiRequest =
          url.pathname === "/api" || url.pathname.startsWith("/api/");

        if (!isApiRequest) {
          await route.continue();
          return;
        }

        const method = request.method();
        const requestPath = `${url.pathname}${url.search}`;

        const description = `${method} ${requestPath}`;

        network.apiRequests.push(description);

        // Translate the browser URL to the origin expected
        // by the existing MSW request handlers.
        const mockRequest = new Request(new URL(requestPath, TEST_API_URL), {
          method,
          headers: request.headers(),
          body: request.postData() ?? undefined,
        });

        const response = await getResponse(handlers, mockRequest);

        if (!response) {
          network.unhandledApiRequests.push(description);

          await route.fulfill({
            status: 501,
            json: {
              detail: `Unhandled API request: ${description}`,
            },
          });

          return;
        }

        await route.fulfill({
          status: response.status,
          contentType:
            response.headers.get("content-type") ?? "application/json",
          body: await response.text(),
        });
      });

      await useFixture(network);

      if (network.unhandledApiRequests.length > 0) {
        throw new Error(
          "Unhandled API requests:\n" + network.unhandledApiRequests.join("\n"),
        );
      }
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
