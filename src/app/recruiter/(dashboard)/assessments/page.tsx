import type { Metadata } from "next";
import AssessmentsClient from "./AssessmentsClient";

export const metadata: Metadata = {
  title: "Assessments | NextLevel Hub",
};

// Role-specific timed assessments: build a question set for a role, approve
// it, then send it to candidates or share a public link for candidates the
// company never emailed.
//
// Sits alongside AI Interviews rather than inside it because the two are
// separate stages of one pipeline — a candidate is interviewed, then
// assessed — and both hang off InterviewInvite rather than a job posting.
export default function RecruiterAssessmentsPage() {
  return <AssessmentsClient />;
}
