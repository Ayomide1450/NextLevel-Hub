import { describe, it, expect } from "vitest";
import crypto from "crypto";
import { verifyWebhookSignature } from "@/lib/paystack";

const SECRET = "test_secret_key";

function sign(body: string, secret: string) {
  return crypto.createHmac("sha512", secret).update(body).digest("hex");
}

describe("verifyWebhookSignature", () => {
  it("accepts a correctly signed body", () => {
    const body = JSON.stringify({ event: "charge.success", data: { reference: "abc123" } });
    expect(verifyWebhookSignature(body, sign(body, SECRET), SECRET)).toBe(true);
  });

  it("rejects a signature computed with the wrong secret", () => {
    const body = JSON.stringify({ event: "charge.success" });
    expect(verifyWebhookSignature(body, sign(body, "wrong_secret"), SECRET)).toBe(false);
  });

  it("rejects a body that was tampered with after signing", () => {
    const originalBody = JSON.stringify({ event: "charge.success", data: { reference: "abc123" } });
    const signature = sign(originalBody, SECRET);
    const tamperedBody = JSON.stringify({ event: "charge.success", data: { reference: "someone-elses-payment" } });
    expect(verifyWebhookSignature(tamperedBody, signature, SECRET)).toBe(false);
  });

  it("rejects a missing signature header", () => {
    const body = JSON.stringify({ event: "charge.success" });
    expect(verifyWebhookSignature(body, null, SECRET)).toBe(false);
  });

  it("rejects when the app's secret key isn't configured", () => {
    const body = JSON.stringify({ event: "charge.success" });
    expect(verifyWebhookSignature(body, sign(body, SECRET), undefined)).toBe(false);
  });

  it("rejects a signature of the wrong length without throwing", () => {
    // timingSafeEqual throws on mismatched buffer lengths if not guarded —
    // this test specifically catches that regression.
    const body = JSON.stringify({ event: "charge.success" });
    expect(() => verifyWebhookSignature(body, "short", SECRET)).not.toThrow();
    expect(verifyWebhookSignature(body, "short", SECRET)).toBe(false);
  });
});
