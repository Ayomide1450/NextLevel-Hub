import type { Metadata } from "next";
import FinalInterviewClient from "./FinalInterviewClient";

// The candidate picks their interview time here, and comes back to this same
// URL on the day to join.
//
// Lives OUTSIDE /app/*, /recruiter/* and /admin/* deliberately: src/proxy.ts
// gates all three, and this candidate has no User row and never touches
// NextAuth. The 32-byte token in the URL is the only credential involved —
// the same arrangement as /interview/invite and /assessment.
export const metadata: Metadata = {
  // Never indexable: the URL contains a live interview token and the page is
  // meaningless to anyone but its recipient.
  title: "Your interview | NextLevel Hub",
  robots: { index: false, follow: false },
};

export default async function FinalInterviewPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <FinalInterviewClient token={token} />;
}
