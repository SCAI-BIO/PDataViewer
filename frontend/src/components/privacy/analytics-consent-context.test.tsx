// @vitest-environment jsdom

import { renderHook } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";

import {
  AnalyticsConsentContext,
  type AnalyticsConsentContextValue,
  useAnalyticsConsent,
} from "./analytics-consent-context";

it.each(["granted", "denied", null] as const)(
  "exposes the provider context with consent %s",
  (consent) => {
    const value: AnalyticsConsentContextValue = {
      consent,
      analyticsAvailable: true,
      openPreferences: vi.fn<() => void>(),
    };

    function Wrapper({ children }: PropsWithChildren) {
      return (
        <AnalyticsConsentContext.Provider value={value}>
          {children}
        </AnalyticsConsentContext.Provider>
      );
    }

    const { result } = renderHook(useAnalyticsConsent, {
      wrapper: Wrapper,
    });

    expect(result.current).toBe(value);
  },
);

it("throws when used outside the analytics consent provider", () => {
  expect(() => renderHook(useAnalyticsConsent)).toThrow(
    "useAnalyticsConsent must be used within AnalyticsConsentProvider",
  );
});
