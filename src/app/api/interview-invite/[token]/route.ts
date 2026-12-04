import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { effectiveInviteStatus } from "@/lib/interview-invite-views";

// GET /api/interview-invite/[token] — what the candidate sees BEFORE
// entering their code: who invited them, for what role, and whether the
// link is still live. Needed because this person has never been to this
// site and arrived from a cold email — landing on a bare code box with no
// context looks exactly like a phishing page.
//
// Unauthenticated by design: possession of the 32-byte token is the only
// thing gating this, and it returns nothing the emailed invite didn't
// already tell the recipient. The 6-digit code is what gates actually
// sitting the interview, and no part of it (not even its hash) is returned
// here.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  try {
    const invite = await prisma.interviewInvite.findUnique({
      where: { token },
      select: {
        companyName: true,
        candidateName: true,
        candidateEmail: true,
        roleTitle: true,
        targetQuestions: true,
        status: true,
        expiresAt: true,
        sessionId: true,
        session: { select: { status: true } },
      },
    });

    if (!invite) return NextResponse.json({ error: "This interview link isn't valid." }, { status: 404 });

    // The session is the authority on whether the interview happened. The
    // invite's COMPLETED flip is allowed to fail silently (see
    // effectiveInviteStatus), and a candidate holding a link whose invite
    // never caught up would otherwise be offered their finished interview to
    // sit a second time.
    const effective = effectiveInviteStatus(invite);
    const usable = effective === "PENDING" || effective === "STARTED";

    return NextResponse.json({
      companyName: invite.companyName,
      // First name only. The full name and the email are what the company
      // typed in, and echoing a full identity back to anyone holding a
      // forwarded link is more than this screen needs to establish trust.
      candidateFirstName: invite.candidateName.split(" ")[0],
      // Masked, purely so the candidate can confirm the invite is for them
      // and not a colleague the link was forwarded by.
      candidateEmailHint: maskEmail(invite.candidateEmail),
      roleTitle: invite.roleTitle,
      targetQuestions: invite.targetQuestions,
      usable,
      // Distinguishes "already done" from "ran out of time" — the candidate
      // needs different next steps for each, and lumping both into "invalid"
      // generates a support ticket every time.
      state: effective,
      expiresAt: invite.expiresAt,
      // True when they started and stopped partway — the entry screen says
      // "resume" rather than "start" so a half-finished interview doesn't
      // look like it was lost.
      resumable: usable && invite.session?.status === "IN_PROGRESS",
    });
  } catch (err) {
    console.error("Interview invite lookup error:", err);
    return NextResponse.json({ error: "Couldn't load this invitation. Please try again." }, { status: 502 });
  }
}

function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "•••";
  const head = local.slice(0, 2);
  return `${head}${"•".repeat(Math.max(2, local.length - 2))}@${domain}`;
}
