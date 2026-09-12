/**
 * Pure state-machine logic for the three-tier deletion approval chain
 * (STAFF requests -> MANAGER recommends -> MASTER approves). Extracted out
 * of the four API routes that use it so the actual transition rules are
 * unit-testable and defined in exactly one place — previously each route
 * inlined its own status check, and one of them (reject) had none at all.
 */

export type DeletionAction = "request" | "recommend" | "reject" | "approve";

export class InvalidDeletionTransition extends Error {}

// Statuses that were never actually public — an AI-extracted draft awaiting
// review, a recruiter's still-pending submission, or something already
// rejected. The three-tier approval chain below exists specifically to
// protect already-*live* content (see CLAUDE.md's "Opportunity deletion
// approval chain" section) from unilateral removal; nothing here has ever
// been shown to a real visitor, so there's nothing for a Manager/Master to
// protect by requiring their sign-off. Any STAFF+ admin can delete one of
// these outright — same single-step reasoning already used for ContactMessage
// deletion. Kept as one shared list (not duplicated in the route and the UI)
// so the two can't drift.
export const NEVER_LIVE_STATUSES = ["AI_DRAFT", "PENDING", "REJECTED"] as const;

// Which Opportunity.status values each action is allowed to start from.
const VALID_FROM: Record<DeletionAction, string[]> = {
  request: ["PUBLISHED"],
  recommend: ["PENDING_DELETION"],
  reject: ["PENDING_DELETION", "RECOMMENDED_DELETION"],
  approve: ["RECOMMENDED_DELETION"],
};

/** Throws InvalidDeletionTransition if `action` isn't valid from `currentStatus`. */
export function assertValidDeletionTransition(currentStatus: string, action: DeletionAction): void {
  if (!VALID_FROM[action].includes(currentStatus)) {
    throw new InvalidDeletionTransition(
      `Cannot ${action} a deletion from status "${currentStatus}" — must currently be ${VALID_FROM[action].join(" or ")}.`
    );
  }
}

/**
 * Returns the Prisma update payload for a transition. "approve" returns an
 * empty object deliberately — the caller (approve-deletion/route.ts) builds
 * its own soft-delete payload instead (status: "DELETED", deletedAt: now),
 * matching this app's project-wide convention of never hard-deleting an
 * Opportunity from user-facing code.
 */
export function buildDeletionUpdate(action: DeletionAction, adminId: string): Record<string, unknown> {
  const now = new Date();
  switch (action) {
    case "request":
      return { status: "PENDING_DELETION", deletionRequestedBy: adminId, deletionRequestedAt: now };
    case "recommend":
      return { status: "RECOMMENDED_DELETION", deletionRecommendedBy: adminId, deletionRecommendedAt: now };
    case "reject":
      return {
        status: "PUBLISHED",
        deletionRequestedBy: null,
        deletionRequestedAt: null,
        deletionRecommendedBy: null,
        deletionRecommendedAt: null,
      };
    case "approve":
      return {};
  }
}
