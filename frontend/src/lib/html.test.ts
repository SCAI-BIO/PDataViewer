import { describe, expect, it } from "vitest";

import { escapeHtml } from "./html";

describe("escapeHtml", () => {
  it.each([
    { value: "&", expected: "&amp;" },
    { value: "<", expected: "&lt;" },
    { value: ">", expected: "&gt;" },
    { value: '"', expected: "&quot;" },
    { value: "'", expected: "&#39;" },
  ])("escapes $value as $expected", ({ value, expected }) => {
    expect(escapeHtml(value)).toBe(expected);
  });

  it.each([
    "",
    "PPMI",
    "Study A",
    "UPDRS III - Total Score",
    "123.45",
    "Parkinson’s disease",
    "München",
    "İstanbul",
    "研究",
  ])("preserves plain text: %s", (value) => {
    expect(escapeHtml(value)).toBe(value);
  });

  it("escapes multiple special characters", () => {
    expect(escapeHtml(`A & B < C > D "E" 'F'`)).toBe(
      "A &amp; B &lt; C &gt; D &quot;E&quot; &#39;F&#39;",
    );
  });

  it("escapes repeated special characters", () => {
    expect(escapeHtml("&&<<>>")).toBe("&amp;&amp;&lt;&lt;&gt;&gt;");
  });

  it("escapes HTML elements", () => {
    expect(escapeHtml("<strong>Study A</strong>")).toBe(
      "&lt;strong&gt;Study A&lt;/strong&gt;",
    );
  });

  it("escapes script elements", () => {
    expect(escapeHtml("<script>alert('test')</script>")).toBe(
      "&lt;script&gt;alert(&#39;test&#39;)&lt;/script&gt;",
    );
  });

  it("escapes HTML containing event handlers", () => {
    expect(escapeHtml('<img src="invalid" onerror="alert(1)">')).toBe(
      "&lt;img src=&quot;invalid&quot; onerror=&quot;alert(1)&quot;&gt;",
    );
  });

  it("escapes existing HTML entities", () => {
    expect(escapeHtml("&lt;script&gt;")).toBe("&amp;lt;script&amp;gt;");
  });

  it("preserves whitespace and line breaks", () => {
    expect(escapeHtml("  Study A\nStudy B\t")).toBe("  Study A\nStudy B\t");
  });
});
