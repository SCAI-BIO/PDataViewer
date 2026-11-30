import { afterEach, vi } from "vitest";

const cleanup =
  typeof document !== "undefined"
    ? (await import("@testing-library/react")).cleanup
    : undefined;

if (typeof document !== "undefined") {
  await import("@testing-library/jest-dom/vitest");
}

afterEach(() => {
  try {
    cleanup?.();
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
