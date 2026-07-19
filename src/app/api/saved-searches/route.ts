import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";

// GET /api/saved-searches — list the user's own saved searches
export async function GET() {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const searches = await prisma.savedSearch.findMany({ where: { userId }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ searches });
}

// POST /api/saved-searches — { query?, category?, label }
export async function POST(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { query, category, label } = await request.json();
  if (!query && !category) return NextResponse.json({ error: "Nothing to save — set a search term or category first." }, { status: 400 });

  const search = await prisma.savedSearch.create({ data: { userId, query, category, label } });
  return NextResponse.json({ search }, { status: 201 });
}
