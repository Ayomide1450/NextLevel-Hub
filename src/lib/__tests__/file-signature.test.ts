import { describe, it, expect } from "vitest";
import { matchesDeclaredType } from "@/lib/file-signature";

describe("matchesDeclaredType", () => {
  it("accepts real JPEG bytes declared as image/jpeg", () => {
    expect(matchesDeclaredType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), "image/jpeg")).toBe(true);
  });

  it("accepts real PNG bytes declared as image/png", () => {
    expect(matchesDeclaredType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), "image/png")).toBe(true);
  });

  it("accepts real WEBP bytes declared as image/webp", () => {
    const buf = Buffer.concat([Buffer.from("RIFF", "ascii"), Buffer.from([0, 0, 0, 0]), Buffer.from("WEBP", "ascii")]);
    expect(matchesDeclaredType(buf, "image/webp")).toBe(true);
  });

  it("accepts real PDF bytes declared as application/pdf", () => {
    expect(matchesDeclaredType(Buffer.from("%PDF-1.4\n", "ascii"), "application/pdf")).toBe(true);
  });

  it("accepts a zip-signature buffer declared as docx", () => {
    expect(
      matchesDeclaredType(Buffer.from([0x50, 0x4b, 0x03, 0x04]), "application/vnd.openxmlformats-officedocument.wordprocessingml.document")
    ).toBe(true);
  });

  it("accepts an OLE compound file declared as legacy .doc", () => {
    expect(matchesDeclaredType(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), "application/msword")).toBe(true);
  });

  it("rejects a PNG's bytes declared as a PDF", () => {
    expect(matchesDeclaredType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "application/pdf")).toBe(false);
  });

  it("rejects plain text declared as an image", () => {
    expect(matchesDeclaredType(Buffer.from("hello world", "ascii"), "image/jpeg")).toBe(false);
  });

  it("rejects a truncated buffer shorter than the signature", () => {
    expect(matchesDeclaredType(Buffer.from([0xff]), "image/jpeg")).toBe(false);
  });

  it("treats an unknown declared type as unverifiable, not rejected", () => {
    expect(matchesDeclaredType(Buffer.from("anything"), "application/json")).toBe(true);
  });
});
