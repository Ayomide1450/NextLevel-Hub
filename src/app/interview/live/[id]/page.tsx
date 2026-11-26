import type { Metadata } from "next";
import LiveInterviewClient from "./LiveInterviewClient";

// The interview room for a company-referred candidate. Deliberately NOT
// under /app/* — that whole subtree is gated by proxy.ts to signed-in
// platform Users, and this candidate has no User row at all. Access is
// decided per-request by the candidate cookie (see interview-actor.ts), so
// this page renders a shell and lets the API reject on 401/404.
export const metadata: Metadata = {
  title: "Your interview | NextLevel Hub",
  robots: { index: false, follow: false },
};

export default async function LiveCandidateInterviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LiveInterviewClient sessionId={id} />;
}
