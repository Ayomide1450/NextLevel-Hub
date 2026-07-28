import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const letter = await prisma.coverLetter.findUnique({ where: { id } });
  if (!letter || letter.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(letter);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const letter = await prisma.coverLetter.findUnique({ where: { id } });
  if (!letter || letter.userId !== userId) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { content } = await request.json();
  const updated = await prisma.coverLetter.update({ where: { id }, data: { content } });
  return NextResponse.json(updated);
}
