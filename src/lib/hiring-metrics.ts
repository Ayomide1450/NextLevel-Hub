import { PIPELINE_COLUMNS } from "@/app/recruiter/(dashboard)/applicants/[opportunityId]/pipeline";

export type FunnelStage = { key: string; label: string; count: number };

/**
 * Groups a recruiter's applications into the same pipeline-stage buckets
 * shown on the applicants page/Kanban board (PIPELINE_COLUMNS), so "how many
 * candidates are at each stage" agrees everywhere in the app rather than
 * introducing a second, slightly different grouping just for analytics.
 */
export function buildFunnel(applications: { status: string }[]): FunnelStage[] {
  return PIPELINE_COLUMNS.map((col) => ({
    key: col.key,
    label: col.label,
    count: applications.filter((a) => (col.statuses as readonly string[]).includes(a.status)).length,
  }));
}

/**
 * Average days from application creation to acceptedAt, across whichever
 * applications have both. Returns null (not 0) when nobody's been hired yet
 * — "no data" and "hired instantly" must never look the same on the chart.
 */
export function averageTimeToHireDays(applications: { createdAt: Date; acceptedAt: Date | null }[]): number | null {
  const hired = applications.filter((a): a is { createdAt: Date; acceptedAt: Date } => a.acceptedAt !== null);
  if (hired.length === 0) return null;

  const totalDays = hired.reduce((sum, a) => sum + (a.acceptedAt.getTime() - a.createdAt.getTime()) / 86_400_000, 0);
  return Math.round((totalDays / hired.length) * 10) / 10;
}
