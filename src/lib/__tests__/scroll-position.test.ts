import { describe, it, expect } from "vitest";
import { isNearBottom } from "@/lib/scroll-position";

describe("isNearBottom", () => {
  it("is true when scrolled exactly to the bottom", () => {
    expect(isNearBottom(1000, 700, 300, 100)).toBe(true); // gap = 0
  });

  it("is false when scrolled far up from the bottom", () => {
    expect(isNearBottom(2000, 100, 300, 100)).toBe(false); // gap = 1600
  });

  it("is true right at the threshold boundary minus one", () => {
    expect(isNearBottom(1000, 601, 300, 100)).toBe(true); // gap = 99 < 100
  });

  it("is false right at the threshold boundary", () => {
    expect(isNearBottom(1000, 600, 300, 100)).toBe(false); // gap = 100, not < 100
  });

  it("is false just past the threshold boundary", () => {
    expect(isNearBottom(1000, 599, 300, 100)).toBe(false); // gap = 101
  });

  it("is true when content is shorter than the container (nothing to scroll)", () => {
    expect(isNearBottom(200, 0, 300, 100)).toBe(true); // gap = -100
  });
});
