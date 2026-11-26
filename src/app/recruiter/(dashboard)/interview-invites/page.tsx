import type { Metadata } from "next";
import InterviewInvitesClient from "./InterviewInvitesClient";

export const metadata: Metadata = {
  title: "AI Interviews | NextLevel Hub",
};

// Invite a candidate to an AI interview without them ever having applied to
// a posting here — built for companies that source candidates elsewhere
// (LinkedIn) and want to use this platform only for the interview step.
export default function InterviewInvitesPage() {
  return <InterviewInvitesClient />;
}
