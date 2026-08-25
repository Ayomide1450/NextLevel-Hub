import { describe, it, expect } from "vitest";
import { prefersMarkdown } from "@/lib/accept-negotiation";

describe("prefersMarkdown", () => {
  it("returns true when markdown is the only type offered", () => {
    expect(prefersMarkdown("text/markdown")).toBe(true);
  });

  it("returns true when markdown carries an explicit q=1", () => {
    expect(prefersMarkdown("text/markdown;q=1.0")).toBe(true);
  });

  it("returns false for a typical browser Accept header (no markdown entry)", () => {
    expect(prefersMarkdown("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")).toBe(false);
  });

  it("returns false when nothing is provided", () => {
    expect(prefersMarkdown(null)).toBe(false);
    expect(prefersMarkdown(undefined)).toBe(false);
    expect(prefersMarkdown("")).toBe(false);
  });

  it("returns false when markdown is explicitly disabled with q=0", () => {
    expect(prefersMarkdown("text/markdown;q=0, text/html")).toBe(false);
  });

  it("prefers markdown when it has an equal or higher q than text/html", () => {
    expect(prefersMarkdown("text/markdown;q=0.9,text/html;q=0.9")).toBe(true);
    expect(prefersMarkdown("text/markdown;q=1.0,text/html;q=0.8")).toBe(true);
  });

  it("prefers html when markdown carries a strictly lower q than text/html", () => {
    expect(prefersMarkdown("text/markdown;q=0.5,text/html;q=0.9")).toBe(false);
  });

  it("prefers markdown over a bare wildcard", () => {
    expect(prefersMarkdown("text/markdown;q=0.8,*/*;q=0.1")).toBe(true);
  });

  it("is case-insensitive on the media type", () => {
    expect(prefersMarkdown("Text/Markdown")).toBe(true);
  });
});
