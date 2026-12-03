import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/rate-limit";
import { confirmIdentity, loadAssessmentForCandidate } from "@/lib/assessment-attempt";
import { IDENTITY_REFUSAL_MESSAGES } from "@/lib/assessment-identity";

/**
 * POST /api/assessments/[token]/identity
 * Body: { name, email }
 *
 * The candidate claims the invitation before the clock will start: they type
 * their name and the address the assessment was sent to, and the email must
 * match. See src/lib/assessment-identity.ts for what that check is worth and
 * why the name is recorded rather than matched.
 *
 * The real gate is in `startAttempt`, not here — this route only records a
 * successful claim. A client that skips this screen and POSTs straight to
 * /start is refused there.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;

  if (!token || token.length < 32) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Per token, same as every other route on this surface. Tighter than the
  // view limit because this one is the only place a wrong answer is
  // meaningful: somebody holding a forwarded link guessing at which of a
  // colleague's addresses was used should run out of attempts long before
  // they get through a list. A real candidate needs one or two.
  const limit = await checkRateLimit(`assessment-identity:${token}`, 10, 60 * 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error:
          "Too many attempts. Wait an hour and try again, or reply to the invitation email and the hiring team can help.",
      },
      { status: 429 }
    );
  }

  let body: { name?: unknown; email?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const result = await confirmIdentity(token, { name: body.name, email: body.email });

  if (!result.ok) {
    if (result.reason === "NOT_FOUND") {
      return NextResponse.json({ error: "This assessment link isn't valid any more." }, { status: 404 });
    }
    // 422 rather than 400: the request was well-formed, the claim was
    // wrong. The client distinguishes them to decide whether to keep the
    // typed values on screen.
    return NextResponse.json(
      { error: IDENTITY_REFUSAL_MESSAGES[result.reason], reason: result.reason },
      { status: 422 }
    );
  }

  // Returns the refreshed view so the runner can render the landing card
  // immediately, rather than confirming and then fetching again.
  const view = await loadAssessmentForCandidate(token);
  if (!view) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return NextResponse.json({ assessment: view, alreadyConfirmed: result.alreadyConfirmed });
}
