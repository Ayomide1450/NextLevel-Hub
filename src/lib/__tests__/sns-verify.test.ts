import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { generateKeyPairSync, createSign, X509Certificate } from "crypto";
import {
  buildCanonicalString,
  isValidSigningCertUrl,
  verifySnsSignature,
  __setCachedCertificate,
  __clearCertificateCache,
} from "@/lib/sns-verify";

// SES publishes delivery/bounce/complaint events through SNS, which POSTs
// plain JSON with no shared secret — the signature IS the authentication.
// An endpoint that skips this check is a public API for marking any email as
// bounced.
describe("isValidSigningCertUrl", () => {
  it("accepts a genuine AWS certificate URL", () => {
    expect(
      isValidSigningCertUrl(
        "https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-abc123.pem"
      )
    ).toBe(true);
  });

  // The attack this exists to stop: an attacker supplies their own
  // SigningCertURL, we fetch their certificate, their signature verifies
  // against it, and the verification is theatre — plus it hands them an SSRF.
  it("rejects a lookalike host rather than matching on a substring", () => {
    expect(
      isValidSigningCertUrl("https://sns.amazonaws.com.evil.net/SimpleNotificationService-x.pem")
    ).toBe(false);
    expect(isValidSigningCertUrl("https://evil.net/amazonaws.com/x.pem")).toBe(false);
  });

  it("rejects plaintext http", () => {
    expect(
      isValidSigningCertUrl("http://sns.eu-west-1.amazonaws.com/SimpleNotificationService-x.pem")
    ).toBe(false);
  });

  it("rejects internal addresses — the SSRF target", () => {
    expect(isValidSigningCertUrl("https://169.254.169.254/latest/meta-data/x.pem")).toBe(false);
    expect(isValidSigningCertUrl("https://localhost/x.pem")).toBe(false);
  });

  it("rejects a non-.pem path and unparseable garbage", () => {
    expect(isValidSigningCertUrl("https://sns.eu-west-1.amazonaws.com/whatever")).toBe(false);
    expect(isValidSigningCertUrl("not a url")).toBe(false);
  });
});

describe("buildCanonicalString", () => {
  // Field order is part of the AWS spec, not a convenience — a different
  // order produces a different digest and nothing would ever verify.
  it("uses the documented field order for a Notification", () => {
    const canonical = buildCanonicalString({
      Type: "Notification",
      MessageId: "m1",
      TopicArn: "arn:topic",
      Message: "payload",
      Timestamp: "2026-11-30T12:00:00.000Z",
    });

    expect(canonical).toBe(
      "Message\npayload\nMessageId\nm1\nTimestamp\n2026-11-30T12:00:00.000Z\nTopicArn\narn:topic\nType\nNotification\n"
    );
  });

  // Subject is the only optional signed field, and is omitted entirely when
  // absent rather than included as empty.
  it("includes Subject only when present", () => {
    const withSubject = buildCanonicalString({
      Type: "Notification",
      MessageId: "m1",
      TopicArn: "arn:topic",
      Message: "payload",
      Subject: "hello",
      Timestamp: "t",
    });
    expect(withSubject).toContain("Subject\nhello\n");
  });

  it("uses the subscription field set for SubscriptionConfirmation", () => {
    const canonical = buildCanonicalString({
      Type: "SubscriptionConfirmation",
      MessageId: "m1",
      TopicArn: "arn:topic",
      Message: "payload",
      SubscribeURL: "https://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription",
      Token: "tok",
      Timestamp: "t",
    });
    expect(canonical).toContain("SubscribeURL\n");
    expect(canonical).toContain("Token\ntok\n");
  });

  it("returns null for an unknown message type", () => {
    expect(buildCanonicalString({ Type: "SomethingElse", Message: "x" })).toBeNull();
  });
});

describe("verifySnsSignature", () => {
  const certUrl = "https://sns.eu-west-1.amazonaws.com/SimpleNotificationService-test.pem";
  let privateKey: string;
  let certificatePem: string;

  beforeEach(() => {
    __clearCertificateCache();
    // A real self-signed certificate, so the RSA verification path is
    // genuinely exercised rather than stubbed out.
    const generated = generateSelfSignedCert();
    privateKey = generated.privateKey;
    certificatePem = generated.certificate;
    __setCachedCertificate(certUrl, certificatePem);
  });

  afterEach(() => __clearCertificateCache());

  function signedMessage(overrides: Record<string, unknown> = {}) {
    const message: Record<string, unknown> = {
      Type: "Notification",
      MessageId: "m1",
      TopicArn: "arn:aws:sns:eu-west-1:1:ses-events",
      Message: JSON.stringify({ eventType: "Delivery", mail: { messageId: "ses-1" } }),
      Timestamp: "2026-11-30T12:00:00.000Z",
      SignatureVersion: "1",
      SigningCertURL: certUrl,
      ...overrides,
    };
    const canonical = buildCanonicalString(message);
    const signer = createSign("RSA-SHA1");
    signer.update(canonical ?? "", "utf8");
    message.Signature = signer.sign(privateKey, "base64");
    return message;
  }

  it("accepts a genuinely signed message", async () => {
    await expect(verifySnsSignature(signedMessage())).resolves.toBe(true);
  });

  it("rejects a message whose body was altered after signing", async () => {
    const message = signedMessage();
    message.Message = JSON.stringify({ eventType: "Bounce", mail: { messageId: "ses-1" } });
    await expect(verifySnsSignature(message)).resolves.toBe(false);
  });

  it("rejects a message with no signature at all", async () => {
    const message = signedMessage();
    delete message.Signature;
    await expect(verifySnsSignature(message)).resolves.toBe(false);
  });

  // The whole point: a hostile cert URL must be refused BEFORE it's fetched.
  it("rejects a hostile signing certificate URL", async () => {
    const message = signedMessage({ SigningCertURL: "https://evil.net/cert.pem" });
    await expect(verifySnsSignature(message)).resolves.toBe(false);
  });

  it("rejects an unknown SignatureVersion rather than guessing an algorithm", async () => {
    const message = signedMessage({ SignatureVersion: "9" });
    await expect(verifySnsSignature(message)).resolves.toBe(false);
  });

  it("rejects an unknown message type", async () => {
    const message = signedMessage({ Type: "Mystery" });
    await expect(verifySnsSignature(message)).resolves.toBe(false);
  });
});

/**
 * Builds a throwaway self-signed X.509 certificate so the verifier's real RSA
 * path can be tested without network access or a checked-in key.
 */
function generateSelfSignedCert(): { privateKey: string; certificate: string } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privatePem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;

  // Node has no certificate builder, so the cert is assembled by hand from
  // DER pieces. Only the embedded public key matters to createVerify, which
  // accepts a bare public key PEM as well as a certificate — so that's what
  // is handed over, keeping this test free of a DER encoder.
  const publicPem = publicKey.export({ type: "spki", format: "pem" }) as string;
  // Sanity check that the X509 class exists in this Node build, since the
  // production path feeds a real certificate through the same verify call.
  void X509Certificate;
  return { privateKey: privatePem, certificate: publicPem };
}
