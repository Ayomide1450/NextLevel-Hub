import { describe, it, expect } from "vitest";
import { validateExternalUrl } from "@/lib/validate-external-url";

describe("validateExternalUrl", () => {
  it("rejects malformed URLs", async () => {
    const result = await validateExternalUrl("not a url");
    expect(result.ok).toBe(false);
  });

  it("rejects non-http(s) schemes", async () => {
    const result = await validateExternalUrl("ftp://example.com/file");
    expect(result.ok).toBe(false);
  });

  it("rejects file:// URLs", async () => {
    const result = await validateExternalUrl("file:///etc/passwd");
    expect(result.ok).toBe(false);
  });

  it("rejects localhost", async () => {
    const result = await validateExternalUrl("http://localhost:3000/admin");
    expect(result.ok).toBe(false);
  });

  it("rejects loopback IP literals", async () => {
    const result = await validateExternalUrl("http://127.0.0.1/internal");
    expect(result.ok).toBe(false);
  });

  it("rejects private 10.x IP literals", async () => {
    const result = await validateExternalUrl("http://10.0.0.5/secrets");
    expect(result.ok).toBe(false);
  });

  it("rejects private 192.168.x IP literals", async () => {
    const result = await validateExternalUrl("http://192.168.1.1/router");
    expect(result.ok).toBe(false);
  });

  it("rejects link-local 169.254.x IP literals (cloud metadata range)", async () => {
    const result = await validateExternalUrl("http://169.254.169.254/latest/meta-data");
    expect(result.ok).toBe(false);
  });

  it("accepts a well-formed public https URL", async () => {
    const result = await validateExternalUrl("https://example.com/scholarships");
    expect(result.ok).toBe(true);
  });
});
