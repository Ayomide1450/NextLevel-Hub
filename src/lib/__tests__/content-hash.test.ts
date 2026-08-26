import { describe, it, expect } from "vitest";
import { hashContent } from "@/lib/content-hash";

describe("hashContent", () => {
  it("returns the same hash for the same content", () => {
    expect(hashContent("hello world")).toBe(hashContent("hello world"));
  });

  it("returns a different hash for different content", () => {
    expect(hashContent("hello world")).not.toBe(hashContent("hello world!"));
  });

  it("returns a 64-character hex string", () => {
    expect(hashContent("anything")).toMatch(/^[0-9a-f]{64}$/);
  });
});
