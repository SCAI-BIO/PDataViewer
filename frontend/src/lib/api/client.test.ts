import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";

import { TEST_API_URL } from "@/test/mocks/handlers";
import { server } from "@/test/mocks/server";

import { api, ApiError } from "./client";

const TEST_PATH = "/test-client";
const TEST_URL = `${TEST_API_URL}${TEST_PATH}`;

describe("api.get", () => {
  it.each(["test-client", "/test-client", "///test-client"])(
    "normalizes the request path: %s",
    async (path) => {
      server.use(
        http.get(TEST_URL, ({ request }) => {
          return HttpResponse.json({
            method: request.method,
            url: request.url,
            accept: request.headers.get("Accept"),
          });
        }),
      );

      await expect(api.get(path)).resolves.toEqual({
        method: "GET",
        url: TEST_URL,
        accept: "application/json",
      });
    },
  );

  it("preserves query parameters", async () => {
    server.use(
      http.get(TEST_URL, ({ request }) => {
        const params = new URL(request.url).searchParams;

        return HttpResponse.json({
          cohort: params.get("cohort"),
          variables: params.getAll("variables"),
        });
      }),
    );

    const params = new URLSearchParams();

    params.set("cohort", "Study A & B");
    params.append("variables", "Age");
    params.append("variables", "Motor score");

    await expect(api.get(`${TEST_PATH}?${params}`)).resolves.toEqual({
      cohort: "Study A & B",
      variables: ["Age", "Motor score"],
    });
  });

  it("preserves custom request headers", async () => {
    server.use(
      http.get(TEST_URL, ({ request }) => {
        return HttpResponse.json({
          accept: request.headers.get("Accept"),
          authorization: request.headers.get("Authorization"),
          custom: request.headers.get("X-Test-Header"),
        });
      }),
    );

    await expect(
      api.get(TEST_PATH, {
        headers: {
          accept: "application/vnd.example+json",
          Authorization: "Bearer synthetic-token",
          "X-Test-Header": "test-value",
        },
      }),
    ).resolves.toEqual({
      accept: "application/vnd.example+json",
      authorization: "Bearer synthetic-token",
      custom: "test-value",
    });
  });

  it("does not mutate supplied headers", async () => {
    const headers = new Headers({
      "X-Test-Header": "test-value",
    });

    server.use(
      http.get(TEST_URL, ({ request }) => {
        return HttpResponse.json({
          accept: request.headers.get("Accept"),
          custom: request.headers.get("X-Test-Header"),
        });
      }),
    );

    await expect(api.get(TEST_PATH, { headers })).resolves.toEqual({
      accept: "application/json",
      custom: "test-value",
    });

    expect(headers.has("Accept")).toBe(false);
    expect(headers.get("X-Test-Header")).toBe("test-value");
  });
});

describe("api.post", () => {
  it.each([
    { body: ["Age", "Motor score"] },
    { body: { cohort: "Study A", variables: ["Age"] } },
    { body: null },
  ])("serializes the JSON request body: $body", async ({ body }) => {
    server.use(
      http.post(TEST_URL, async ({ request }) => {
        const payload: unknown = await request.json();

        return HttpResponse.json({
          method: request.method,
          contentType: request.headers.get("Content-Type"),
          accept: request.headers.get("Accept"),
          body: payload,
        });
      }),
    );

    await expect(api.post(TEST_PATH, body)).resolves.toEqual({
      method: "POST",
      contentType: "application/json",
      accept: "application/json",
      body,
    });
  });

  it("preserves custom headers while enforcing JSON content type", async () => {
    const headers = new Headers({
      "Content-Type": "text/plain",
      Accept: "application/vnd.example+json",
      Authorization: "Bearer synthetic-token",
    });

    server.use(
      http.post(TEST_URL, ({ request }) => {
        return HttpResponse.json({
          contentType: request.headers.get("Content-Type"),
          accept: request.headers.get("Accept"),
          authorization: request.headers.get("Authorization"),
        });
      }),
    );

    await expect(api.post(TEST_PATH, ["Age"], { headers })).resolves.toEqual({
      contentType: "application/json",
      accept: "application/vnd.example+json",
      authorization: "Bearer synthetic-token",
    });

    expect(headers.get("Content-Type")).toBe("text/plain");
  });
});

describe("API error handling", () => {
  it.each([
    {
      status: 400,
      body: { detail: " Invalid request " },
      message: "Invalid request",
    },
    {
      status: 401,
      body: { detail: "Could not validate credentials" },
      message: "Could not validate credentials",
    },
    {
      status: 422,
      body: {
        detail: [
          { msg: " First validation error " },
          { msg: "Second validation error" },
        ],
      },
      message: "First validation error; Second validation error",
    },
    {
      status: 422,
      body: {
        detail: [
          null,
          "invalid",
          {},
          { msg: 42 },
          { msg: "" },
          { msg: "   " },
          { msg: "Valid validation error" },
        ],
      },
      message: "Valid validation error",
    },
    {
      status: 503,
      body: { message: " Service unavailable " },
      message: "Service unavailable",
    },
    {
      status: 400,
      body: {
        detail: "Preferred detail",
        message: "Secondary message",
      },
      message: "Preferred detail",
    },
    {
      status: 400,
      body: {
        detail: "   ",
        message: "Fallback message",
      },
      message: "Fallback message",
    },
    {
      status: 422,
      body: {
        detail: [{ msg: " " }, {}],
        message: "Validation failed",
      },
      message: "Validation failed",
    },
    {
      status: 500,
      body: { detail: 42 },
      message: "Request failed (HTTP 500)",
    },
    {
      status: 500,
      body: { message: 42 },
      message: "Request failed (HTTP 500)",
    },
    {
      status: 500,
      body: { message: "   " },
      message: "Request failed (HTTP 500)",
    },
    {
      status: 500,
      body: {},
      message: "Request failed (HTTP 500)",
    },
    {
      status: 500,
      body: null,
      message: "Request failed (HTTP 500)",
    },
    {
      status: 500,
      body: "Internal server error",
      message: "Request failed (HTTP 500)",
    },
  ])(
    "extracts the error message for HTTP $status: $message",
    async ({ status, body, message }) => {
      server.use(
        http.get(TEST_URL, () => {
          return HttpResponse.json(body, { status });
        }),
      );

      const request = api.get(TEST_PATH);

      await expect(request).rejects.toBeInstanceOf(ApiError);

      await expect(request).rejects.toMatchObject({
        name: "ApiError",
        status,
        message,
      });
    },
  );

  it("handles non-JSON error responses", async () => {
    server.use(
      http.get(TEST_URL, () => {
        return HttpResponse.text("Bad Gateway", {
          status: 502,
        });
      }),
    );

    await expect(api.get(TEST_PATH)).rejects.toMatchObject({
      name: "ApiError",
      status: 502,
      message: "Request failed (HTTP 502)",
    });
  });

  it("handles POST error responses", async () => {
    server.use(
      http.post(TEST_URL, () => {
        return HttpResponse.json(
          { detail: "Invalid variable selection" },
          { status: 422 },
        );
      }),
    );

    await expect(
      api.post(TEST_PATH, ["Unknown variable"]),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 422,
      message: "Invalid variable selection",
    });
  });

  it("rejects HTTP 204 responses when JSON is expected", async () => {
    server.use(
      http.get(TEST_URL, () => {
        return new HttpResponse(null, { status: 204 });
      }),
    );

    await expect(api.get(TEST_PATH)).rejects.toThrow(
      "Expected a JSON response, but the server returned HTTP 204.",
    );
  });

  it("propagates JSON parsing errors from successful responses", async () => {
    server.use(
      http.get(TEST_URL, () => {
        return HttpResponse.text("Invalid JSON", {
          status: 200,
          headers: {
            "Content-Type": "application/json",
          },
        });
      }),
    );

    await expect(api.get(TEST_PATH)).rejects.toBeInstanceOf(SyntaxError);
  });

  it("propagates network failures", async () => {
    server.use(http.get(TEST_URL, () => HttpResponse.error()));

    await expect(api.get(TEST_PATH)).rejects.toBeInstanceOf(TypeError);
  });
});

describe("request cancellation", () => {
  it("forwards the abort signal for GET requests", async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch");

    server.use(http.get(TEST_URL, () => HttpResponse.json(["Age"])));

    await expect(
      api.get(TEST_PATH, { signal: controller.signal }),
    ).resolves.toEqual(["Age"]);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      TEST_URL,
      expect.objectContaining({
        method: "GET",
        signal: controller.signal,
      }),
    );
  });

  it("forwards the abort signal for POST requests", async () => {
    const controller = new AbortController();
    const fetch = vi.spyOn(globalThis, "fetch");

    server.use(http.post(TEST_URL, () => HttpResponse.json([])));

    await expect(
      api.post(TEST_PATH, ["Age"], {
        signal: controller.signal,
      }),
    ).resolves.toEqual([]);

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      TEST_URL,
      expect.objectContaining({
        method: "POST",
        signal: controller.signal,
      }),
    );
  });

  it("rejects requests with an already aborted signal", async () => {
    const controller = new AbortController();

    controller.abort();

    server.use(http.get(TEST_URL, () => HttpResponse.json(["Age"])));

    await expect(
      api.get(TEST_PATH, { signal: controller.signal }),
    ).rejects.toMatchObject({
      name: "AbortError",
    });
  });
});

describe("API configuration", () => {
  it("removes trailing slashes from the API base URL", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_API_URL", `${TEST_API_URL}///`);

    const { api: configuredApi } = await import("./client");

    server.use(
      http.get(TEST_URL, ({ request }) => {
        return HttpResponse.json({
          url: request.url,
        });
      }),
    );

    await expect(configuredApi.get("///test-client")).resolves.toEqual({
      url: TEST_URL,
    });
  });

  it.each([{ value: undefined }, { value: "" }, { value: "///" }])(
    "rejects missing API configuration: $value",
    async ({ value }) => {
      vi.resetModules();
      vi.stubEnv("VITE_API_URL", value);

      await expect(import("./client")).rejects.toThrow(
        "VITE_API_URL is not configured",
      );
    },
  );
});
