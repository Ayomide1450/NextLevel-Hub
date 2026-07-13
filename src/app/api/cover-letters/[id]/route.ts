import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const letter = await prisma.coverLetter.findUnique({ where: { id } });
  if (!letter || letter.userId !== session.user.id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(letter);
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const letter = await prisma.coverLetter.findUnique({ where: { id } });
  if (!letter || letter.userId !== session.user.id) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { content } = await request.json();
  const updated = await prisma.coverLetter.update({ where: { id }, data: { content } });
  return NextResponse.json(updated);
}
