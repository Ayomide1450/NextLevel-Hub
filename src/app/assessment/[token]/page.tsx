import type { Metadata } from "next";
import AssessmentRunner from "@/components/assessment/AssessmentRunner";

// The candidate's assessment page.
//
// Lives OUTSIDE /app/*, /recruiter/* and /admin/* deliberately: src/proxy.ts
// gates all three, and this candidate has no User row and never touches
// NextAuth. The 32-byte token in the URL is the only credential involved
// (see INTERVIEW-PHASE-2-PLAN.md).
export const metadata: Metadata = {
  title: "Your assessment | NextLevel Hub",
  // Never indexable: the URL contains a live assessment token, and the page
  // is meaningless to anyone but its recipient. Same reasoning as the
  // interview invite page.
  robots: { index: false, follow: false },
};

export default async function AssessmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  // No Suspense boundary needed here, unlike the interview invite page: the
  // runner reads nothing from the query string, so there is no
  // useSearchParams to wrap.
  return <AssessmentRunner token={token} />;
}
