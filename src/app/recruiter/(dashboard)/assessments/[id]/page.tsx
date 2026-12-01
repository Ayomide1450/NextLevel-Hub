import type { Metadata } from "next";
import TemplateReviewClient from "./TemplateReviewClient";

export const metadata: Metadata = {
  title: "Review assessment | NextLevel Hub",
};

// The review-and-approve screen. This is the human half of "AI writes, human
// approves" — nothing generated here can reach a candidate until a recruiter
// has been through this page and pressed approve.
export default async function AssessmentTemplatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <TemplateReviewClient templateId={id} />;
}
