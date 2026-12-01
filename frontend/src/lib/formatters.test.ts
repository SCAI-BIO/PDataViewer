import { describe, expect, it } from "vitest";

import { formatMeasurement, formatNumber } from "./formatters";

const invalidValues = [
  { label: "null", value: null },
  { label: "undefined", value: undefined },
  { label: "NaN", value: NaN },
  { label: "positive infinity", value: Infinity },
  { label: "negative infinity", value: -Infinity },
];

describe("formatNumber", () => {
  it.each([
    { value: 0, expected: "0" },
    { value: 1234, expected: "1,234" },
    { value: -1234, expected: "-1,234" },
    { value: 1234567, expected: "1,234,567" },
    { value: 12.5, expected: "12.5" },
    { value: 1234.56789, expected: "1,234.568" },
  ])("formats $value as $expected", ({ value, expected }) => {
    expect(formatNumber(value)).toBe(expected);
  });

  it.each(invalidValues)("returns the fallback for $label", ({ value }) => {
    expect(formatNumber(value)).toBe("N/R");
    expect(formatNumber(value, "Unavailable")).toBe("Unavailable");
  });

  it("does not use the fallback for finite values", () => {
    expect(formatNumber(0, "Unavailable")).toBe("0");
    expect(formatNumber(42, "Unavailable")).toBe("42");
  });

  it("supports an empty fallback", () => {
    expect(formatNumber(null, "")).toBe("");
  });
});

describe("formatMeasurement", () => {
  it.each([
    { value: 0, expected: "0" },
    { value: 12.5, expected: "12.5" },
    { value: 1.234567, expected: "1.2346" },
    { value: 12345.678, expected: "12,346" },
    { value: -1234.567, expected: "-1,234.6" },
    { value: 0.000123456, expected: "0.00012346" },
  ])("formats $value as $expected", ({ value, expected }) => {
    expect(formatMeasurement(value)).toBe(expected);
  });

  it.each(invalidValues)("returns the fallback for $label", ({ value }) => {
    expect(formatMeasurement(value)).toBe("N/R");
    expect(formatMeasurement(value, "Unavailable")).toBe("Unavailable");
  });

  it("does not use the fallback for finite values", () => {
    expect(formatMeasurement(0, "Unavailable")).toBe("0");
    expect(formatMeasurement(42, "Unavailable")).toBe("42");
  });

  it("supports an empty fallback", () => {
    expect(formatMeasurement(undefined, "")).toBe("");
  });
});
