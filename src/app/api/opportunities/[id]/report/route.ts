import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { checkRateLimit } from "@/lib/rate-limit";
import { sendEmail } from "@/lib/email";
import { escapeHtml } from "@/lib/html-escape";

const VALID_REASONS = ["asked_for_money", "fake_listing", "suspicious_recruiter", "other"];

// POST /api/opportunities/[id]/report — { reason, details? }
// Any logged-in user can flag a listing. Rate-limited so the report feature
// itself can't be abused to spam the review queue.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Please log in to report a listing." }, { status: 401 });

  const { allowed } = await checkRateLimit(`report-opportunity:${userId}`, 5, 60 * 60 * 1000);
  if (!allowed) return NextResponse.json({ error: "Too many reports submitted — please try again later." }, { status: 429 });

  const { reason, details } = await request.json();
  if (!VALID_REASONS.includes(reason)) return NextResponse.json({ error: "Invalid reason." }, { status: 400 });

  const [opportunity, user] = await Promise.all([
    prisma.opportunity.findUnique({ where: { id }, select: { title: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true } }),
  ]);
  if (!opportunity) return NextResponse.json({ error: "Not found." }, { status: 404 });

  await prisma.opportunityReport.create({
    data: { opportunityId: id, reporterId: userId, reporterName: user?.name || user?.email || "Unknown", reason, details },
  });

  const alertTo = process.env.ALERT_EMAIL;
  if (alertTo) {
    sendEmail(
      alertTo,
      `Listing reported: ${opportunity.title}`,
      `<p><strong>${escapeHtml(user?.name || user?.email || "Unknown")}</strong> reported "${escapeHtml(opportunity.title)}" — reason: <strong>${reason.replace(/_/g, " ")}</strong>.</p>
       ${details ? `<p>Details: ${escapeHtml(String(details))}</p>` : ""}
       <p>Review it in the admin panel under Reported Listings.</p>`
    ).catch(() => {});
  }

  return NextResponse.json({ message: "Thanks — our team will review this." });
}
