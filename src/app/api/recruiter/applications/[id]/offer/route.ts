import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getApplicantAccess, canManageApplicantsOf } from "@/lib/recruiter-applicant-access";
import { sendApplicationStatusEmail } from "@/lib/email";
import { notifyOfferSent } from "@/lib/application-notify";
import { formatSalaryRange } from "@/lib/salary";
import { checkRateLimit } from "@/lib/rate-limit";

// POST /api/recruiter/applications/[id]/offer — { amount?, currency?, period?, startDate?, terms? }
// Creates a new Offer row (not an update to an existing one — see the
// schema's own comment on why a revision is a fresh row) and moves the
// application to the OFFER pipeline stage if it isn't already there.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const application = await prisma.application.findUnique({
    where: { id },
    include: { opportunity: { select: { title: true, organization: true, submittedBy: true } }, user: { select: { name: true, email: true } } },
  });
  if (!application) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const access = await getApplicantAccess(userId);
  if (!canManageApplicantsOf(application.opportunity.submittedBy, access)) {
    return NextResponse.json({ error: "Forbidden — you can only manage applicants for postings in your workspace." }, { status: 403 });
  }

  const { allowed, retryAfterMs } = await checkRateLimit(`app-offer:${userId}`, 20, 10 * 60_000);
  if (!allowed) {
    return NextResponse.json({ error: "You're sending offers too quickly — slow down a bit.", retryAfterMs }, { status: 429 });
  }

  const { amount, currency, period, startDate, terms } = await request.json().catch(() => ({}));
  const parsedAmount = amount === "" || amount == null ? null : Number(amount);
  if (parsedAmount != null && !Number.isFinite(parsedAmount)) {
    return NextResponse.json({ error: "Amount must be a number." }, { status: 400 });
  }

  const offer = await prisma.offer.create({
    data: {
      applicationId: id,
      amount: parsedAmount,
      currency: currency || null,
      period: period || null,
      startDate: startDate ? new Date(startDate) : null,
      terms: terms || null,
      createdByRecruiterId: userId,
    },
  });

  await prisma.application.update({ where: { id }, data: { status: "OFFER" } });

  const salaryLabel = formatSalaryRange({ salaryMin: parsedAmount, salaryMax: parsedAmount, salaryCurrency: currency, salaryPeriod: period });
  const summary = [salaryLabel, startDate ? `Start date: ${new Date(startDate).toLocaleDateString()}` : null, terms || null].filter(Boolean).join(" — ");

  sendApplicationStatusEmail(
    application.user.email,
    application.user.name || "there",
    application.opportunity.title,
    application.opportunity.organization,
    "OFFER",
    summary || null,
    id
  ).catch(() => {});
  notifyOfferSent(application.userId, application.opportunity.title, application.opportunity.organization, id);

  return NextResponse.json({ offer }, { status: 201 });
}
