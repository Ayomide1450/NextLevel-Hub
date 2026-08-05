import { describe, it, expect } from "vitest";
import { titleCase } from "../format-enum";

describe("titleCase", () => {
  it("converts SCREAMING_SNAKE_CASE to Title Case", () => {
    expect(titleCase("ACCEPTED")).toBe("Accepted");
    expect(titleCase("UNDER_REVIEW")).toBe("Under Review");
    expect(titleCase("FINAL_INTERVIEW")).toBe("Final Interview");
  });

  it("handles a single word", () => {
    expect(titleCase("PENDING")).toBe("Pending");
  });

  it("collapses multiple consecutive underscores instead of leaving empty words", () => {
    expect(titleCase("FOO__BAR")).toBe("Foo Bar");
  });

  it("is idempotent on already-lowercase input", () => {
    expect(titleCase("declined")).toBe("Declined");
  });
});
