import { describe, it, expect } from "vitest";
import { checkCandidateIdentity, IDENTITY_REFUSAL_MESSAGES } from "@/lib/assessment-identity";

const INVITED = "ada.lovelace@example.com";

function check(name: unknown, email: unknown) {
  return checkCandidateIdentity({ submittedName: name, submittedEmail: email, invitedEmail: INVITED });
}

describe("checkCandidateIdentity", () => {
  it("accepts the invited address", () => {
    expect(check("Ada Lovelace", INVITED)).toEqual({ ok: true, name: "Ada Lovelace" });
  });

  // The two real-world failures worth absorbing: a phone capitalising the
  // first letter, and a trailing space from a copy-paste. Refusing either
  // would lock somebody out of a test over nothing.
  it("forgives capitalisation and surrounding whitespace", () => {
    expect(check("Ada", "  Ada.Lovelace@Example.COM  ").ok).toBe(true);
  });

  it("refuses a different address", () => {
    expect(check("Ada Lovelace", "ada@other.com")).toEqual({ ok: false, reason: "EMAIL_MISMATCH" });
  });

  // Deliberately NOT treated as equivalent. The check's whole job is "this is
  // the address we wrote to", and a plus-alias is a different mailbox as far
  // as everything else in this app is concerned.
  it("treats plus-addressing as a different address", () => {
    expect(check("Ada", "ada.lovelace+jobs@example.com")).toEqual({
      ok: false,
      reason: "EMAIL_MISMATCH",
    });
  });

  it("refuses a malformed address before comparing it", () => {
    expect(check("Ada", "not-an-email")).toEqual({ ok: false, reason: "EMAIL_INVALID" });
  });

  it("requires a name", () => {
    expect(check("", INVITED)).toEqual({ ok: false, reason: "NAME_MISSING" });
    expect(check("   ", INVITED)).toEqual({ ok: false, reason: "NAME_MISSING" });
    expect(check(null, INVITED)).toEqual({ ok: false, reason: "NAME_MISSING" });
  });

  // The headline rule. Recruiters type names inconsistently and in bulk, so
  // a name comparison would refuse legitimate candidates over somebody
  // else's typo — with nobody to appeal to.
  it("never refuses on the name, however unlike the invited one", () => {
    expect(check("A. Lovelace", INVITED).ok).toBe(true);
    expect(check("ada", INVITED).ok).toBe(true);
    expect(check("Someone Else Entirely", INVITED).ok).toBe(true);
  });

  it("returns the normalized name to store", () => {
    const result = check("  ada    lovelace  ", INVITED);
    expect(result).toEqual({ ok: true, name: "ada lovelace" });
  });

  // Whoever holds a forwarded link must not learn the recipient's address
  // from the error text. The masked hint beside the form is the only clue.
  it("never puts the invited address in the refusal copy", () => {
    for (const message of Object.values(IDENTITY_REFUSAL_MESSAGES)) {
      expect(message).not.toContain(INVITED);
      expect(message).not.toContain("ada");
    }
  });
});
