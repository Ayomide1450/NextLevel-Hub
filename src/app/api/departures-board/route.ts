import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

const CATEGORY_DISPLAY: Record<string, string> = {
  SCHOLARSHIP: "Scholarship", REMOTE_JOB: "Remote Job", JOB: "Job", INTERNSHIP: "Internship",
  GRANT: "Grant", FELLOWSHIP: "Fellowship", COMPETITION: "Competition", CONFERENCE: "Conference",
  FREE_TRAINING: "Training", PAID_TRAINING: "Training", UNITED_NATIONS: "UN Programme", LEADERSHIP_PROGRAM: "Leadership",
};

function boardStatus(deadline: string | null): "boarding" | "open" | "final" {
  if (!deadline) return "open";
  const daysLeft = Math.ceil((new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  if (daysLeft <= 7) return "final";
  if (daysLeft <= 30) return "boarding";
  return "open";
}

function closesLabel(deadline: string | null): string {
  if (!deadline) return "Open";
  const daysLeft = Math.ceil((new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  return daysLeft <= 0 ? "Today" : `${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
}

// GET /api/departures-board?limit=3 — public, read-only. Powers the
// departures-board widget on both the homepage and every auth page. Built as
// its own client-fetchable endpoint specifically because AuthShell is used
// inside several "use client" pages (login, signup, etc.) — a Client
// Component cannot import and render an async Server Component in its own
// tree, so the board's data has to be fetched this way, not via a direct
// server-side Prisma call inside AuthShell itself.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const limit = Number(searchParams.get("limit")) || 4;

  const realOpportunities = await prisma.opportunity.findMany({
    where: { status: "PUBLISHED", OR: [{ deadline: null }, { deadline: { gte: new Date() } }] },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  const rows = realOpportunities.map((o) => ({
    id: o.id,
    dest: o.title,
    org: `${o.organization} · ${o.destinationCountry || (o.remote ? "Remote" : "")}`,
    type: CATEGORY_DISPLAY[o.category] ?? o.category,
    closes: closesLabel(o.deadline?.toISOString() ?? null),
    status: boardStatus(o.deadline?.toISOString() ?? null),
  }));

  return NextResponse.json({ rows });
}
