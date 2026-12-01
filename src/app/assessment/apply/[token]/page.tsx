import type { Metadata } from "next";
import PublicAssessmentApply from "@/components/assessment/PublicAssessmentApply";

// The public entry point a recruiter pastes into a job post or a LinkedIn
// message. Unlike /assessment/[token], this URL is MEANT to be shared, so it
// deliberately reveals nothing but the role, the company, and what the test
// covers (see the API route).
//
// Still not indexable. A search engine listing a live hiring link produces
// applications the company never solicited, and the link carries a use cap
// that strangers would burn through.
export const metadata: Metadata = {
  title: "Take an assessment | NextLevel Hub",
  robots: { index: false, follow: false },
};

export default async function PublicAssessmentApplyPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <PublicAssessmentApply token={token} />;
}
