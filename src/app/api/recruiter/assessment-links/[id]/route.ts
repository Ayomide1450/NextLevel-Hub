import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { getTeamContext } from "@/lib/recruiter-team";

/**
 * Switches a shared link on or off, or adjusts its stop conditions.
 *
 * The off switch is the important half: this is how a recruiter closes a
 * link once the role is filled, and it has to be a single toggle rather than
 * a deletion, because the assessments already taken through it must keep
 * their `publicLinkId` — that pointer is what tells a reviewer the identity
 * behind each one was self-asserted.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json({ error: "Your access level is read-only." }, { status: 403 });
  }

  const link = await prisma.assessmentPublicLink.findFirst({
    where: { id, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    select: { id: true },
  });
  if (!link) return NextResponse.json({ error: "Not found" }, { status: 404 });

  let body: { enabled?: unknown; maxUses?: unknown; expiresAt?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  if (typeof body.enabled === "boolean") data.enabled = body.enabled;

  if (body.maxUses === null) data.maxUses = null;
  else if (typeof body.maxUses === "number" && Number.isInteger(body.maxUses) && body.maxUses > 0) {
    data.maxUses = Math.min(1000, body.maxUses);
  }

  if (body.expiresAt === null) data.expiresAt = null;
  else if (typeof body.expiresAt === "string" && body.expiresAt) {
    const expiresAt = new Date(body.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) {
      return NextResponse.json({ error: "That expiry date isn't valid." }, { status: 400 });
    }
    data.expiresAt = expiresAt;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  }

  // Clearing BOTH stop conditions is refused here exactly as it is at
  // creation — otherwise the rule would be trivially bypassed by creating a
  // bounded link and then unbounding it.
  const next = await prisma.assessmentPublicLink.findUnique({
    where: { id },
    select: { maxUses: true, expiresAt: true },
  });
  const finalMaxUses = "maxUses" in data ? (data.maxUses as number | null) : next?.maxUses ?? null;
  const finalExpiresAt = "expiresAt" in data ? (data.expiresAt as Date | null) : next?.expiresAt ?? null;
  if (finalMaxUses === null && finalExpiresAt === null) {
    return NextResponse.json(
      { error: "Keep either a response limit or an expiry date on this link." },
      { status: 400 }
    );
  }

  await prisma.assessmentPublicLink.update({ where: { id }, data });
  return NextResponse.json({ ok: true });
}

/**
 * Soft-deletes a shared link.
 *
 * Soft, so the assessments taken through it keep pointing at it. A hard
 * delete would null out every `publicLinkId` and silently promote a set of
 * self-registered candidates to looking exactly like invited ones — which
 * is the single thing this model exists to prevent.
 */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const team = await getTeamContext(userId);
  if (!team.canInviteCandidates) {
    return NextResponse.json({ error: "Your access level is read-only." }, { status: 403 });
  }

  const link = await prisma.assessmentPublicLink.findFirst({
    where: { id, recruiterId: { in: team.visibleRecruiterIds }, deletedAt: null },
    select: { id: true },
  });
  if (!link) return NextResponse.json({ error: "Not found" }, { status: 404 });

  await prisma.assessmentPublicLink.update({
    where: { id },
    // Disabled as well as deleted: isPublicLinkOpen checks deletedAt first,
    // but leaving `enabled: true` on a deleted row would make any future
    // query that forgets the deletedAt filter serve a live link.
    data: { deletedAt: new Date(), enabled: false },
  });

  return NextResponse.json({ ok: true });
}
