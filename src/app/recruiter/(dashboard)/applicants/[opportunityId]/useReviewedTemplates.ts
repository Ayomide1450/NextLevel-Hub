"use client";
import { useCallback, useEffect, useState } from "react";

// Shared by the per-card SendAssessmentForm and the bulk send panel.
//
// Extracted rather than copied because the filter below is a rule, not a
// detail: if one of the two callers forgot it, that caller would offer
// templates the send route refuses, and the recruiter would meet the rule as
// an error message instead of as an absent option.

export type ReviewedTemplate = {
  id: string;
  title: string;
  roleTitle: string | null;
  roleFamilyLabel: string;
  reviewedAt: string | null;
  batteryItemCount: number;
  batterySeconds: number;
  sectionCount: number;
};

export function describeMinutes(seconds: number): string {
  return `${Math.round(seconds / 60)} min`;
}

/**
 * Loads the workspace's *reviewed* assessment templates, once, on demand.
 *
 * `load()` is called when a form is first opened rather than on mount: an
 * applicants list of 50 rows would otherwise pay for this request 50 times
 * over to populate a dropdown almost nobody expands.
 *
 * Unreviewed templates are filtered out because the send route refuses them
 * — that check is the single enforcement point for "AI writes, human
 * approves" — so listing one only produces an option that always errors.
 */
export function useReviewedTemplates() {
  const [templates, setTemplates] = useState<ReviewedTemplate[] | null>(null);
  const [error, setError] = useState("");
  const [requested, setRequested] = useState(false);

  const load = useCallback(() => setRequested(true), []);

  useEffect(() => {
    if (!requested || templates !== null) return;
    let cancelled = false;
    fetch("/api/recruiter/assessment-templates")
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Couldn't load your assessments.");
        return data.templates as ReviewedTemplate[];
      })
      .then((all) => {
        if (!cancelled) setTemplates(all.filter((t) => t.reviewedAt));
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Something went wrong.");
      });
    return () => {
      cancelled = true;
    };
  }, [requested, templates]);

  return { templates, error, load };
}
