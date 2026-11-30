import { NextResponse } from "next/server";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getTeamContext, resolveVerifiedCompany } from "@/lib/recruiter-team";
import { resolveActorName } from "@/lib/interview-invite-events";
import {
  sendManualInviteReminders,
  isReminderGroup,
} from "@/lib/interview-invite-manual-reminders";
import { logError } from "@/lib/error-log";

// Up to 25 sequential email sends, same as the batched create route.
export const maxDuration = 30;

/**
 * POST /api/recruiter/interview-invites/remind
 * Body: { group: "NOT_STARTED" | "IN_PROGRESS" }
 *
 * One click chases a whole group. The per-candidate cooldown lives in the lib
 * (MANUAL_REMINDER_COOLDOWN_MS) so a double-click is a no-op rather than a
 * second email; the rate limit here is the coarser guard on the endpoint
 * itself.
 */
export async function POST(request: Request) {
  const recruiterId = await getVerifiedUserId();
  if (!recruiterId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // Same gate as creating an invite: this endpoint emails strangers. An
  // unverified account must not be able to reach them by any route, and
  // "reminder" is not a lesser kind of contact.
  const company = await resolveVerifiedCompany(recruiterId);
  if (!company.ok) {
    return NextResponse.json(
      {
        error:
          company.reason === "NOT_RECRUITER"
            ? "Only recruiter accounts can send interview reminders."
            : "Your company needs to be verified before you can contact candidates.",
      },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const group = (body as { group?: unknown } | null)?.group;
  if (!isReminderGroup(group)) {
    return NextResponse.json(
      { error: "group must be NOT_STARTED or IN_PROGRESS." },
      { status: 400 }
    );
  }

  // Generous because each allowed call is itself capped at 25 candidates and
  // the real protection against mailing one person repeatedly is the
  // per-candidate cooldown. This limit exists to stop a loop, not a workflow.
  const { allowed } = await checkRateLimit(`interview-invite-remind:${recruiterId}`, 12, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json(
      { error: "You've sent a lot of reminders in the last hour. Try again shortly." },
      { status: 429 }
    );
  }

  try {
    const team = await getTeamContext(recruiterId);
    const actorName = await resolveActorName(recruiterId);
    const result = await sendManualInviteReminders(group, team.visibleRecruiterIds, {
      id: recruiterId,
      name: actorName,
    });
    return NextResponse.json(result);
  } catch (err) {
    console.error("Manual invite reminder batch failed:", err);
    logError("interview-invite-remind", err);
    return NextResponse.json({ error: "Could not send reminders. Please try again." }, { status: 500 });
  }
}
