import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import { resolveActorName } from "@/lib/interview-invite-events";
import {
  countExpiredCloseable,
  closeOutExpiredInvites,
  closeOutOneInvite,
} from "@/lib/interview-manual-close-out";
import { logError } from "@/lib/error-log";

// Up to 25 sequential email sends, same as the reminder and create routes.
export const maxDuration = 30;

/**
 * Shared gate for both verbs.
 *
 * Same verification check as creating an invite or sending a reminder: this
 * endpoint emails strangers, and a closing message is not a lesser kind of
 * contact than an opening one.
 */
async function authorize() {
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) {
    return { ok: false as const, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const company = await resolveVerifiedCompany(recruiterId);
  if (!company.ok) {
    return {
      ok: false as const,
      response: NextResponse.json(
        {
          error:
            company.reason === "NOT_RECRUITER"
              ? "Only recruiter accounts can close candidates out."
              : "Your company needs to be verified before you can contact candidates.",
        },
        { status: 403 }
      ),
    };
  }

  return { ok: true as const, recruiterId };
}

/**
 * GET /api/recruiter/interview-invites/close-out
 * → { count }
 *
 * The number the confirmation step shows. It exists as its own read because a
 * bulk rejection must never be the first thing a click does: the recruiter is
 * told how many real people will be emailed, and confirms that number. It is
 * produced by the same query that then acts, so the preview cannot disagree
 * with the outcome.
 */
export async function GET() {
  const auth = await authorize();
  if (!auth.ok) return auth.response;

  try {
    const team = await getTeamContext(auth.recruiterId);
    const count = await countExpiredCloseable(team.visibleRecruiterIds);
    return NextResponse.json({ count });
  } catch (err) {
    logError("interview-invite-close-out-count", err);
    return NextResponse.json({ error: "Could not check expired candidates." }, { status: 500 });
  }
}

/**
 * POST /api/recruiter/interview-invites/close-out
 * Body: {} — every expired, undecided candidate in the workspace
 *       { inviteId } — that one candidate
 *
 * Moves them to Rejected and sends the "not completed" email, which is a
 * different message from an ordinary rejection: it says the window closed
 * without a submission, and invites a reply if something went wrong
 * technically. See interview-manual-close-out.ts for why the batch is
 * stricter about stage than the single candidate.
 */
export async function POST(request: Request) {
  const auth = await authorize();
  if (!auth.ok) return auth.response;
  const recruiterId = auth.recruiterId;

  // A body is optional: no body at all means "all of them".
  let inviteId: string | null = null;
  try {
    const body = (await request.json()) as { inviteId?: unknown } | null;
    if (body && body.inviteId !== undefined && body.inviteId !== null) {
      if (typeof body.inviteId !== "string" || !body.inviteId.trim()) {
        return NextResponse.json({ error: "inviteId must be a string." }, { status: 400 });
      }
      inviteId = body.inviteId.trim();
    }
  } catch {
    // No JSON body — the batch form.
  }

  // Each allowed call is itself capped at 25 candidates. This limit is here
  // to stop a loop, not a workflow; closing out is also naturally
  // self-limiting, since a closed candidate cannot be closed again.
  const { allowed } = await checkRateLimit(`interview-invite-close-out:${recruiterId}`, 12, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { error: "You've closed out a lot of candidates in the last hour. Try again shortly." },
      { status: 429 }
    );
  }

  try {
    const team = await getTeamContext(recruiterId);
    const actor = { id: recruiterId, name: await resolveActorName(recruiterId) };

    if (inviteId) {
      const result = await closeOutOneInvite(inviteId, team.visibleRecruiterIds, actor);
      if (!result.ok) {
        // 404 only for a candidate that isn't theirs; the rest are real
        // states with a different next action, so they get 409 and a sentence
        // that names the action.
        const status = result.reason === "NOT_FOUND" ? 404 : 409;
        return NextResponse.json({ error: SINGLE_REFUSALS[result.reason] }, { status });
      }
      return NextResponse.json(result);
    }

    const result = await closeOutExpiredInvites(team.visibleRecruiterIds, actor);
    return NextResponse.json(result);
  } catch (err) {
    console.error("Manual close-out failed:", err);
    logError("interview-invite-close-out", err);
    return NextResponse.json(
      { error: "Could not close those candidates out. Please try again." },
      { status: 500 }
    );
  }
}

const SINGLE_REFUSALS: Record<string, string> = {
  NOT_FOUND: "That candidate could not be found.",
  COMPLETED:
    "This candidate completed their interview, so this isn't the right message for them — set their stage to Rejected instead, which lets you write to them directly.",
  REVOKED:
    "You revoked this invite, so they were never given the chance to complete it — this message would blame them for that. Set their stage to Rejected instead if you want to write to them.",
  NOT_EXPIRED:
    "This candidate's invite hasn't expired yet, so they still have time. Revoke it if you want to stop them now.",
  ALREADY_DECIDED: "This candidate has already been closed out.",
};
