import { describe, it, expect } from "vitest";
import { isValidEmail, normalizeEmailForDuplicateCheck } from "@/lib/validate-email";

describe("isValidEmail", () => {
  it("accepts a normal email", () => {
    expect(isValidEmail("amaka@example.com")).toBe(true);
  });

  it("rejects the exact junk pattern seen in production", () => {
    expect(isValidEmail("qwww...wwwwe,,,@yete.com")).toBe(false);
  });

  it("rejects a missing @", () => {
    expect(isValidEmail("notanemail.com")).toBe(false);
  });

  it("rejects a missing domain extension", () => {
    expect(isValidEmail("a@b")).toBe(false);
  });

  it("rejects a leading dot in the local part", () => {
    expect(isValidEmail(".test@example.com")).toBe(false);
  });

  it("rejects a trailing dot right before the @", () => {
    expect(isValidEmail("test.@example.com")).toBe(false);
  });

  it("rejects consecutive dots in the local part", () => {
    expect(isValidEmail("te..st@example.com")).toBe(false);
  });

  it("rejects an empty local part", () => {
    expect(isValidEmail("@example.com")).toBe(false);
  });

  it("rejects a malformed domain with no name before the extension", () => {
    expect(isValidEmail("test@.com")).toBe(false);
  });
});

describe("normalizeEmailForDuplicateCheck", () => {
  it("strips dots from a gmail local part", () => {
    expect(normalizeEmailForDuplicateCheck("rom.odejo.p5.2.7@gmail.com")).toBe("romodejop527@gmail.com");
  });

  it("strips a +tag from a gmail local part", () => {
    expect(normalizeEmailForDuplicateCheck("amaka+test@gmail.com")).toBe("amaka@gmail.com");
  });

  it("treats the dotted and undotted gmail forms as identical", () => {
    expect(normalizeEmailForDuplicateCheck("rom.odejo@gmail.com")).toBe(normalizeEmailForDuplicateCheck("romodejo@gmail.com"));
  });

  it("does NOT strip dots for a non-gmail domain", () => {
    expect(normalizeEmailForDuplicateCheck("first.last@company.com")).toBe("first.last@company.com");
  });

  it("still lowercases and trims regardless of domain", () => {
    expect(normalizeEmailForDuplicateCheck("  Amaka@Example.COM  ")).toBe("amaka@example.com");
  });
});
