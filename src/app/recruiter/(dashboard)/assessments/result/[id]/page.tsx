import type { Metadata } from "next";
import AssessmentResultClient from "./AssessmentResultClient";

export const metadata: Metadata = {
  title: "Assessment result | NextLevel Hub",
};

// One candidate's assessment: their answers, the auto marks, the AI's
// suggestions on the written answers, the integrity notes, and the reviewer's
// own decision.
//
// Sits under /result/ rather than sharing the /[id]/ segment with the
// template editor because the two are different objects with different ids —
// a CandidateAssessment and an AssessmentTemplate — and collapsing them into
// one route would make a wrong id silently load the wrong thing.
export default async function AssessmentResultPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <AssessmentResultClient assessmentId={id} />;
}
