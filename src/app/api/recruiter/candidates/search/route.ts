import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedUserId } from "@/lib/auth-helpers";
import { searchCandidates } from "@/lib/candidate-search";

// GET /api/recruiter/candidates/search?q=&skills=a,b&education=&country=
// Any recruiter account can search — this isn't scoped to "your own
// opportunities" the way applicant management is, since the whole point is
// discovering people who haven't applied to anything of yours yet.
export async function GET(request: Request) {
  const userId = await getVerifiedUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!user || user.role !== "RECRUITER") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") || undefined;
  const education = searchParams.get("education") || undefined;
  const country = searchParams.get("country") || undefined;
  const skillsParam = searchParams.get("skills");
  const skills = skillsParam ? skillsParam.split(",").map((s) => s.trim()).filter(Boolean) : undefined;

  const results = await searchCandidates({ query: q, skills, education, country, limit: 30 });
  return NextResponse.json({ results });
}
