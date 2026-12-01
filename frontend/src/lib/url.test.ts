import { describe, expect, it } from "vitest";

import { safeExternalUrl } from "./url";

describe("safeExternalUrl", () => {
  it.each([
    {
      value: "https://example.test",
      expected: "https://example.test/",
    },
    {
      value: "http://example.test",
      expected: "http://example.test/",
    },
    {
      value: "https://example.test/study",
      expected: "https://example.test/study",
    },
    {
      value: "https://doi.org/10.0000/example",
      expected: "https://doi.org/10.0000/example",
    },
    {
      value: "https://example.test/study?id=123#metadata",
      expected: "https://example.test/study?id=123#metadata",
    },
    {
      value: "https://example.test:8443/study",
      expected: "https://example.test:8443/study",
    },
  ])("accepts valid HTTP(S) URL: $value", ({ value, expected }) => {
    expect(safeExternalUrl(value)).toBe(expected);
  });

  it.each([
    {
      value: "HTTPS://EXAMPLE.TEST",
      expected: "https://example.test/",
    },
    {
      value: "  https://example.test/study  ",
      expected: "https://example.test/study",
    },
    {
      value: "https://example.test/Study A",
      expected: "https://example.test/Study%20A",
    },
    {
      value: "https://example.test:443/study",
      expected: "https://example.test/study",
    },
    {
      value: "http://example.test:80/study",
      expected: "http://example.test/study",
    },
    {
      value: "https://example.test/a/../study",
      expected: "https://example.test/study",
    },
  ])("normalizes $value", ({ value, expected }) => {
    expect(safeExternalUrl(value)).toBe(expected);
  });

  it.each([null, "", " ", "\t\n"])(
    "rejects missing or blank URLs: %s",
    (value) => {
      expect(safeExternalUrl(value)).toBeNull();
    },
  );

  it.each([
    "example.test",
    "not a URL",
    "https://",
    "http://",
    "https://invalid host.test",
    "https://example.test:invalid",
    "https://example.test:99999",
    "https://[invalid]",
  ])("rejects malformed or incomplete URLs: %s", (value) => {
    expect(safeExternalUrl(value)).toBeNull();
  });

  it.each([
    "/cohorts",
    "./study",
    "../study",
    "//example.test/study",
    "#metadata",
    "?id=123",
  ])("rejects relative URLs: %s", (value) => {
    expect(safeExternalUrl(value)).toBeNull();
  });

  it.each([
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "  javascript:alert(1)",
    "java\tscript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "ftp://example.test/study",
    "mailto:test@example.test",
    "tel:+49123456789",
    "blob:https://example.test/resource",
    "about:blank",
    "ws://example.test",
    "wss://example.test",
  ])("rejects unsupported URL protocols: %s", (value) => {
    expect(safeExternalUrl(value)).toBeNull();
  });
});
