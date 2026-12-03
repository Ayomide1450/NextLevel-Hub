import { describe, it, expect } from "vitest";
import {
  checkAssessmentEligibility,
  isEligibleForAssessment,
  INELIGIBILITY_MESSAGES,
} from "@/lib/assessment-eligibility";

function invite(over: Partial<Parameters<typeof checkAssessmentEligibility>[0]> = {}) {
  return { status: "COMPLETED", stage: "INTERVIEW", applicationId: null, ...over };
}

describe("checkAssessmentEligibility", () => {
  it("allows a candidate who completed their AI interview", () => {
    expect(checkAssessmentEligibility(invite())).toEqual({ eligible: true });
  });

  // The whole point. Previously the picker offered every invite, so a
  // stranger who never turned up could be sent a timed test for a role
  // nobody had screened them for.
  it("refuses a candidate who never started their interview", () => {
    expect(checkAssessmentEligibility(invite({ status: "PENDING" }))).toEqual({
      eligible: false,
      reason: "INTERVIEW_NOT_COMPLETED",
    });
  });

  it("refuses one who started but did not finish", () => {
    expect(checkAssessmentEligibility(invite({ status: "STARTED" })).eligible).toBe(false);
  });

  it("refuses one whose invite expired unused", () => {
    expect(checkAssessmentEligibility(invite({ status: "EXPIRED" })).eligible).toBe(false);
  });

  // Our withdrawal, not their no-show — so it gets its own reason and its
  // own next action (invite them again), exactly like the close-out refusals.
  it("distinguishes a revoked invite from a no-show", () => {
    expect(checkAssessmentEligibility(invite({ status: "REVOKED" }))).toEqual({
      eligible: false,
      reason: "INTERVIEW_REVOKED",
    });
  });

  // The worst email this product could send.
  it("refuses a candidate who has already been decided about", () => {
    for (const stage of ["REJECTED", "ACCEPTED"]) {
      expect(checkAssessmentEligibility(invite({ stage }))).toEqual({
        eligible: false,
        reason: "ALREADY_DECIDED",
      });
    }
  });

  it("refuses a decided candidate even though they completed the interview", () => {
    expect(
      checkAssessmentEligibility(invite({ status: "COMPLETED", stage: "REJECTED" })).eligible
    ).toBe(false);
  });

  // The exemption that has to exist: an applicant to the company's own
  // posting reaches the assessment stage WITHOUT an interview by design (see
  // applicant-assessment-invite.ts, whose shim invite starts at stage
  // ASSESSMENT). A rule ignoring this would delete that whole path.
  it("allows a job applicant who was never invited to an interview", () => {
    expect(
      checkAssessmentEligibility({
        status: "PENDING",
        stage: "ASSESSMENT",
        applicationId: "app-1",
      })
    ).toEqual({ eligible: true });
  });

  it("still refuses an applicant once they have been decided about", () => {
    expect(
      checkAssessmentEligibility({
        status: "PENDING",
        stage: "REJECTED",
        applicationId: "app-1",
      }).eligible
    ).toBe(false);
  });

  it("isEligibleForAssessment agrees with the detailed check", () => {
    expect(isEligibleForAssessment(invite())).toBe(true);
    expect(isEligibleForAssessment(invite({ status: "PENDING" }))).toBe(false);
  });

  // Each refusal has to name the next action — "not eligible" alone just
  // sends the recruiter looking for a bug.
  it("gives every refusal a reason with an action in it", () => {
    for (const message of Object.values(INELIGIBILITY_MESSAGES)) {
      expect(message.length).toBeGreaterThan(40);
    }
  });
});
