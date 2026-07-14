import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { assertValidDeletionTransition, buildDeletionUpdate, InvalidDeletionTransition } from "@/lib/deletion-workflow";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({ where: { id } });
  if (!opportunity) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return NextResponse.json(opportunity);
}

// Admin-only (STAFF+): update an opportunity
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = await request.json();
  const { deadline, ...rest } = body;
  const updated = await prisma.opportunity.update({
    where: { id },
    data: { ...rest, deadline: deadline ? new Date(deadline) : null },
  });
  return NextResponse.json(updated);
}

// Admin-only (STAFF+): REQUEST deletion — does not delete anything yet.
// This is step 1 of the three-tier approval chain: STAFF requests ->
// MANAGER recommends -> MASTER approves (see /admin/deletion-requests).
// A STAFF member cannot delete anything unilaterally by design.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const existing = await prisma.opportunity.findUnique({ where: { id }, select: { status: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  try {
    assertValidDeletionTransition(existing.status, "request");
  } catch (err) {
    if (err instanceof InvalidDeletionTransition) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  const updated = await prisma.opportunity.update({
    where: { id },
    data: buildDeletionUpdate("request", admin.id),
  });
  return NextResponse.json({ requested: true, opportunity: updated });
}
