import { describe, it, expect } from "vitest";
import {
  classifyInvite,
  effectiveInviteStatus,
  INVITE_WORKING_VIEWS,
} from "@/lib/interview-invite-views";

describe("effectiveInviteStatus", () => {
  const future = new Date(Date.now() + 60_000);
  const past = new Date(Date.now() - 60_000);

  // The reported bug, and the reason this function exists. The invite→
  // COMPLETED flip lives in a try/catch that swallows its error (rightly — a
  // bookkeeping failure must not undo a finished interview), and nothing
  // reconciled it. A candidate whose interview AND report both existed showed
  // as "Expired", was filed as still-in-flight, and so never appeared in
  // Awaiting decision. The session is the authority on what happened.
  it("reports a finished interview as complete even when the invite never caught up", () => {
    expect(
      effectiveInviteStatus({ status: "STARTED", expiresAt: past, session: { status: "COMPLETED" } })
    ).toBe("COMPLETED");
    expect(
      effectiveInviteStatus({ status: "PENDING", expiresAt: future, session: { status: "COMPLETED" } })
    ).toBe("COMPLETED");
  });

  it("leaves an unfinished session alone", () => {
    expect(
      effectiveInviteStatus({ status: "STARTED", expiresAt: future, session: { status: "IN_PROGRESS" } })
    ).toBe("STARTED");
  });

  // Expiry is computed, never stored: nothing sweeps PENDING rows on a
  // schedule, so the clock has to be consulted on read.
  it("computes expiry from the clock", () => {
    expect(effectiveInviteStatus({ status: "PENDING", expiresAt: past, session: null })).toBe("EXPIRED");
    expect(effectiveInviteStatus({ status: "PENDING", expiresAt: future, session: null })).toBe("PENDING");
  });

  it("never calls a revoked or completed invite expired", () => {
    expect(effectiveInviteStatus({ status: "REVOKED", expiresAt: past, session: null })).toBe("REVOKED");
    expect(effectiveInviteStatus({ status: "COMPLETED", expiresAt: past, session: null })).toBe("COMPLETED");
  });

  it("accepts the ISO string the API layer hands it", () => {
    expect(
      effectiveInviteStatus({ status: "PENDING", expiresAt: past.toISOString(), session: null })
    ).toBe("EXPIRED");
  });

  // The two functions have to agree, or a candidate is correctly relabelled
  // and still filed in the wrong tab.
  it("feeds classifyInvite so a stranded completion lands in Awaiting decision", () => {
    const invite = { status: "STARTED", expiresAt: past, session: { status: "COMPLETED" } };

    expect(classifyInvite({ status: effectiveInviteStatus(invite), stage: "INTERVIEW" })).toBe(
      "awaiting"
    );
  });
});

const at = (status: string, stage: string) => classifyInvite({ status, stage });

describe("classifyInvite", () => {
  it("puts a finished interview nobody has decided about in Awaiting decision", () => {
    expect(at("COMPLETED", "INTERVIEW")).toBe("awaiting");
  });

  it("keeps candidates still in flight in the working list", () => {
    expect(at("PENDING", "INTERVIEW")).toBe("active");
    expect(at("STARTED", "INTERVIEW")).toBe("active");
  });

  // The headline rule. An expired invite looks dead but is recoverable for 48
  // hours (AUTO_CLOSE_GRACE_MS), and the reminder flow tells the recruiter to
  // Resend it. Moving it out of the working list at expiry would hide that
  // recovery action during the only window it exists in.
  it("keeps an expired invite in the working list while Resend can still save it", () => {
    expect(at("EXPIRED", "INTERVIEW")).toBe("active");
  });

  // ...and it leaves once it is genuinely finished, which is the stage change
  // the sweep makes — the same moment the candidate is actually told.
  it("moves it to Closed once the sweep has closed it out", () => {
    expect(at("EXPIRED", "REJECTED")).toBe("closed");
  });

  it("treats a decision as a decision, whatever the invite status says", () => {
    for (const status of ["PENDING", "STARTED", "COMPLETED", "EXPIRED", "REVOKED"]) {
      expect(at(status, "REJECTED"), status).toBe("closed");
      expect(at(status, "ACCEPTED"), status).toBe("closed");
    }
  });

  // The correction real data forced. Requiring the DEFAULT stage as well
  // matched NOBODY on the live workspace: all six candidates with completed
  // interviews and real scores had been moved to Final interview, so the tab
  // built to answer "who is waiting on me" was empty while six people waited.
  // Every stage between finishing and a final decision counts.
  it("counts every mid-pipeline stage as awaiting a decision", () => {
    expect(at("COMPLETED", "SHORTLISTED")).toBe("awaiting");
    expect(at("COMPLETED", "ASSESSMENT")).toBe("awaiting");
    expect(at("COMPLETED", "FINAL_INTERVIEW")).toBe("awaiting");
    expect(at("COMPLETED", "REFERENCE_CHECK")).toBe("awaiting");
    // Offer too: somebody is waiting on a reply, which is not a closed case.
    expect(at("COMPLETED", "OFFER")).toBe("awaiting");
  });

  it("files a revoked invite as closed without calling it a decision about the person", () => {
    expect(at("REVOKED", "INTERVIEW")).toBe("closed");
  });

  // Every row must land in exactly one tab, or a candidate is either
  // invisible or double-counted. Both are worse than any particular
  // classification being debatable.
  it("classifies every status/stage combination into exactly one view", () => {
    const statuses = ["PENDING", "STARTED", "COMPLETED", "EXPIRED", "REVOKED", "WHO_KNOWS"];
    const stages = [
      "INTERVIEW",
      "SHORTLISTED",
      "ASSESSMENT",
      "FINAL_INTERVIEW",
      "REFERENCE_CHECK",
      "OFFER",
      "ACCEPTED",
      "REJECTED",
      "SOME_FUTURE_STAGE",
    ];
    for (const status of statuses) {
      for (const stage of stages) {
        expect(INVITE_WORKING_VIEWS, `${status}/${stage}`).toContain(at(status, stage));
      }
    }
  });

  // A stage added by a newer deploy must not make rows vanish. Falling
  // through to the working list is the safe default: visible and actionable
  // beats hidden.
  it("falls back to a visible tab for an unknown stage", () => {
    expect(at("COMPLETED", "SOME_FUTURE_STAGE")).toBe("awaiting");
    expect(at("PENDING", "SOME_FUTURE_STAGE")).toBe("active");
  });
});
