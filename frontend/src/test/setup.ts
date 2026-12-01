import { afterAll, afterEach, beforeAll, vi } from "vitest";

import { server } from "./mocks/server";

const cleanup =
  typeof document !== "undefined"
    ? (await import("@testing-library/react")).cleanup
    : undefined;

if (typeof document !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
}

beforeAll(() => {
  server.listen({
    onUnhandledFrame: "error",
  });
});

afterEach(() => {
  try {
    cleanup?.();
  } finally {
    server.resetHandlers();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});

afterAll(() => {
  server.close();
});
