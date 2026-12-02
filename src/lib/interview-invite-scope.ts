import type { Prisma } from "@prisma/client";

// What counts as a LIVE interview invite — one shared definition, because
// the two that existed drifted apart and emailed people.
//
// Found by clicking "Remind all to start" in production. The list showed one
// candidate under NOT STARTED; the reminder reported eleven. The reminder
// query excluded only `deletedAt`, while the list ALSO excluded invites whose
// session had been deleted — so thirteen candidates the recruiter had deleted
// were invisible in both the Interviews and the Deleted tab, and still being
// chased by email. There was no way to see them and no way to stop it.
//
// Two shapes count as deleted and both have to be handled: an invite
// soft-deleted here (`deletedAt` set), and a session deleted before invite
// soft-deletion existed, which left the invite row untouched and pointing at
// a dead session.
//
// The rule this encodes: **if a candidate is not visible in the recruiter's
// list, nothing may email them.** Any new query that reads invites to act on
// them belongs here too — that is the whole reason this is a constant rather
// than three correct copies.
export const LIVE_INVITE_SCOPE = {
  deletedAt: null,
  NOT: { session: { status: "DELETED" } },
} satisfies Prisma.InterviewInviteWhereInput;
