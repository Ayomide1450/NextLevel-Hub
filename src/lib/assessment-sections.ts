// The four-section battery: what a candidate actually sits, in what order,
// for how long, and which parts are scored at all.
//
// Zero Next/Prisma imports — the recruiter's composer renders these labels
// and plain-Node Vitest pins the rules, the same constraint
// assessment-roles.ts carries.
//
// --- Why four sections ---
//
// A role-specific test alone answers "can they do this job's work?" and
// nothing else. Three things it cannot see are the ones that most often
// explain a bad hire: whether the person can read and write clearly enough
// for the role, whether they can handle the numbers it involves, and how
// they are disposed to work. So the battery is:
//
//   1. ENGLISH       — comprehension, usage, written reasoning
//   2. QUANTITATIVE  — numeracy and data interpretation
//   3. PERSONALITY   — a Big Five trait profile, NOT a score
//   4. ROLE          — the role-specific items from assessment-roles.ts
//
// --- Three properties worth understanding before editing ---
//
// **Only ROLE is AI-generated.** The first three sections are
// role-independent by construction, so they come from fixed curated banks
// (assessment-bank-*.ts) rather than from a model. That is not a
// cost-saving: it is the reason an AI provider being down, rate-limited or
// out of tokens cannot affect a candidate sitting a test. Generation happens
// once, recruiter-side, before anything is sent; the candidate's critical
// path makes no AI call at all.
//
// **PERSONALITY is not scored.** It produces trait scores, never points, and
// never contributes to the total. See assessment-personality.ts for why that
// separation is load-bearing rather than fussy.
//
// **Each section has its own clock.** A single clock across the whole
// battery lets a candidate spend forty of forty-five minutes on the English
// section and never reach the role questions — which produces a report that
// says nothing about them and reads as if they failed. Per-section timing is
// also how every real aptitude battery is administered, for the same reason.

export type AssessmentSectionValue = "ENGLISH" | "QUANTITATIVE" | "PERSONALITY" | "ROLE";

export type AssessmentSection = {
  value: AssessmentSectionValue;
  label: string;
  /** Shown to the recruiter in the composer. */
  hint: string;
  /**
   * Shown to the CANDIDATE on the section's intro card. Written to be read
   * by someone about to be timed: what it is, how long, and — for
   * personality — that there is no right answer.
   */
  candidateBlurb: string;
  /** How many items the candidate is served. */
  itemCount: number;
  /** Time allowed for this section alone. */
  durationSeconds: number;
  /**
   * Whether this section's items carry marks that count toward the total.
   * False for PERSONALITY, which is reported as a profile.
   */
  scored: boolean;
  /**
   * Whether the items come from an AI model. True only for ROLE. Everything
   * else is a fixed bank — see the module comment.
   */
  aiGenerated: boolean;
};

// Item counts and durations are set from published timing norms for
// commercial aptitude batteries rather than from round numbers:
//
//   - Verbal/English reasoning is normally administered at 30–75 seconds per
//     item (15–25 min for 20–30 items). 12 items in 10 minutes is 50s/item,
//     comfortably inside that band, and deliberately nearer the generous end
//     because several items here require reading a passage first.
//
//   - Numerical reasoning runs slower — 45–90 seconds per item — because
//     each item means reading a table or chart and then calculating. SHL's
//     Verify numerical test allows 18 items in 25 minutes (~83s). 10 items
//     in 13 minutes is 78s/item.
//
//   - Personality inventories are conventionally UNTIMED, because a time
//     limit on a self-report measures reading speed and adds anxiety to the
//     one section where anxiety distorts the result. We cannot leave a
//     section untimed inside a server-enforced battery, so the allowance is
//     set generously instead: 30 Likert items at ~12 seconds each is about 6
//     minutes of work, given 8. Nobody who reads at a normal pace will feel
//     this clock.
//
//   - ROLE keeps a per-family duration from assessment-roles.ts, since a
//     spot-the-bug item and a written scenario are not the same length of
//     work. itemCount/durationSeconds here are the fallbacks used only if a
//     family somehow resolves to nothing.
//
// Total for the full battery: 62 items in roughly 48 minutes. That is long
// for a screening step and the recruiter can switch sections off, but it is
// what a four-section battery honestly costs — and it is still shorter than
// the 60-90 minutes a comparable commercial battery takes.
export const ASSESSMENT_SECTIONS: readonly AssessmentSection[] = [
  {
    value: "ENGLISH",
    label: "English & verbal reasoning",
    hint: "Comprehension, usage, and reasoning from a written passage. Fixed bank, same for every role.",
    candidateBlurb:
      "Reading, usage and reasoning from short passages. Read each passage carefully — the answer is always in the text, not in what you already know about the topic.",
    itemCount: 12,
    durationSeconds: 10 * 60,
    scored: true,
    aiGenerated: false,
  },
  {
    value: "QUANTITATIVE",
    label: "Quantitative reasoning",
    hint: "Numeracy, percentages, rates and reading data from a table. Fixed bank, same for every role.",
    candidateBlurb:
      "Numbers, percentages and reading data from tables. A rough calculation is usually enough to tell the options apart — you are not expected to work to the decimal place.",
    itemCount: 12,
    durationSeconds: 15 * 60,
    scored: true,
    aiGenerated: false,
  },
  {
    value: "PERSONALITY",
    label: "Work-style questionnaire",
    hint: "Big Five trait profile. NOT scored and never ranked — reported as a profile alongside the marks.",
    // Deliberately says "no right answer" and "not marked" in the candidate's
    // own words. A self-report inventory answered strategically is worthless,
    // and the single biggest driver of strategic answering is a candidate
    // believing it is being marked.
    candidateBlurb:
      "How you prefer to work. There are no right or wrong answers here and this section is not marked — answer as you actually are, not as you think an employer wants. Your first instinct is usually the most accurate.",
    itemCount: 30,
    durationSeconds: 8 * 60,
    scored: false,
    aiGenerated: false,
  },
  {
    value: "ROLE",
    label: "Role-specific questions",
    hint: "Generated from the role title and job description, then reviewed by you before anything is sent.",
    candidateBlurb:
      "Questions about the work itself. Some ask you to read something and spot a problem with it; others ask you to write a short answer.",
    itemCount: 10,
    durationSeconds: 25 * 60,
    scored: true,
    aiGenerated: true,
  },
];

/**
 * The order sections are sat in, and it is not arbitrary.
 *
 * English first because it is the gentlest start and every candidate can
 * engage with it immediately. Quantitative second, while concentration is
 * still fresh, since it is the most effortful section. Personality third as
 * a deliberate break from being tested. Role last because it is the section
 * the hiring decision actually rests on, and putting it first would mean the
 * aptitude sections eat into the attention a candidate brings to it.
 */
export const SECTION_ORDER: readonly AssessmentSectionValue[] = ASSESSMENT_SECTIONS.map(
  (s) => s.value
);

export const DEFAULT_SECTIONS: readonly AssessmentSectionValue[] = SECTION_ORDER;

const SECTION_BY_VALUE = new Map(ASSESSMENT_SECTIONS.map((s) => [s.value, s]));

export function isAssessmentSection(value: unknown): value is AssessmentSectionValue {
  return typeof value === "string" && SECTION_BY_VALUE.has(value as AssessmentSectionValue);
}

/**
 * Resolves a stored section value, falling back to ROLE rather than
 * throwing — a question row written by a future version of this file must
 * not break an existing report. Same contract as getRoleFamily.
 */
export function getSection(value: string | null | undefined): AssessmentSection {
  return SECTION_BY_VALUE.get(value as AssessmentSectionValue) ?? SECTION_BY_VALUE.get("ROLE")!;
}

export function sectionLabel(value: string | null | undefined): string {
  return getSection(value).label;
}

/** Whether this section's items carry marks that count toward the total. */
export function isSectionScored(value: string | null | undefined): boolean {
  return getSection(value).scored;
}

/**
 * Puts an arbitrary list of section values into sitting order, dropping
 * anything unrecognised and anything repeated.
 *
 * Order is imposed here rather than trusted from the caller: the stored
 * array on a template is whatever a recruiter's checkboxes produced, and the
 * sequence above is a design decision, not a preference.
 */
export function normalizeSections(
  values: readonly unknown[] | null | undefined
): AssessmentSectionValue[] {
  const wanted = new Set((values ?? []).filter(isAssessmentSection));
  return SECTION_ORDER.filter((s) => wanted.has(s));
}

export type SectionPlanEntry = {
  section: AssessmentSectionValue;
  itemCount: number;
  durationSeconds: number;
  scored: boolean;
};

/**
 * The battery a candidate will sit: which sections, how many items each, and
 * how long each gets.
 *
 * This is SNAPSHOTTED onto the candidate's assessment row at send time, for
 * the same reason the questions themselves are copied rather than referenced
 * — a recruiter editing the template must not change the shape of a test
 * somebody is already sitting. Everything downstream (the clock, the runner,
 * the report) reads the snapshot, never this function.
 */
export function buildSectionPlan(args: {
  sections: readonly unknown[] | null | undefined;
  /** Item count and duration for the ROLE section, from the role family. */
  roleItemCount?: number | null;
  roleDurationSeconds?: number | null;
  /** Per-section duration overrides a recruiter set by hand, in seconds. */
  durationOverrides?: Partial<Record<AssessmentSectionValue, number>> | null;
}): SectionPlanEntry[] {
  const chosen = normalizeSections(args.sections);
  const sections = chosen.length > 0 ? chosen : [...SECTION_ORDER];

  return sections.map((value) => {
    const def = getSection(value);
    const isRole = value === "ROLE";

    const itemCount =
      isRole && args.roleItemCount && args.roleItemCount > 0
        ? args.roleItemCount
        : def.itemCount;

    const base =
      isRole && args.roleDurationSeconds && args.roleDurationSeconds > 0
        ? args.roleDurationSeconds
        : def.durationSeconds;

    const override = args.durationOverrides?.[value];
    const durationSeconds = clampSectionDuration(
      typeof override === "number" && override > 0 ? override : base
    );

    return { section: value, itemCount, durationSeconds, scored: def.scored };
  });
}

// Bounds on a single section. The floor is lower than the whole-battery
// floor because one section legitimately can be short; the ceiling keeps any
// one section from turning the battery into a take-home with a countdown.
export const MIN_SECTION_SECONDS = 2 * 60;
export const MAX_SECTION_SECONDS = 60 * 60;

export function clampSectionDuration(seconds: number): number {
  if (!Number.isFinite(seconds)) return MIN_SECTION_SECONDS;
  return Math.min(MAX_SECTION_SECONDS, Math.max(MIN_SECTION_SECONDS, Math.round(seconds)));
}

/** Total time across every section — what the invite email promises. */
export function planTotalSeconds(plan: readonly SectionPlanEntry[]): number {
  return plan.reduce((sum, entry) => sum + entry.durationSeconds, 0);
}

/** Total items across every section — what the landing page shows. */
export function planTotalItems(plan: readonly SectionPlanEntry[]): number {
  return plan.reduce((sum, entry) => sum + entry.itemCount, 0);
}

/**
 * Items that actually carry marks. The denominator of the score, and
 * deliberately not planTotalItems: counting the 30 unscored personality
 * items into a maximum would make every candidate's percentage look like a
 * catastrophe.
 */
export function planScoredItems(plan: readonly SectionPlanEntry[]): number {
  return plan.reduce((sum, entry) => (entry.scored ? sum + entry.itemCount : sum), 0);
}

/**
 * Parses a snapshot back out of the JSON column, discarding anything
 * malformed.
 *
 * Returns an empty array rather than throwing or substituting defaults for a
 * row it cannot read. A silently-substituted plan would hand a candidate a
 * different battery than the one that was issued to them, which is the exact
 * failure snapshotting exists to prevent — better for the caller to see that
 * there is no plan and say so.
 */
export function parseSectionPlan(value: unknown): SectionPlanEntry[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const plan: SectionPlanEntry[] = [];

  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    if (!isAssessmentSection(entry.section)) continue;
    if (seen.has(entry.section)) continue;

    const itemCount = entry.itemCount;
    const durationSeconds = entry.durationSeconds;
    if (typeof itemCount !== "number" || !Number.isFinite(itemCount) || itemCount < 0) continue;
    if (typeof durationSeconds !== "number" || !Number.isFinite(durationSeconds)) continue;

    seen.add(entry.section);
    plan.push({
      section: entry.section,
      itemCount: Math.round(itemCount),
      durationSeconds: clampSectionDuration(durationSeconds),
      // Read from the section definition, not from the stored row: whether
      // personality counts toward a score is a product rule, not something
      // a persisted blob gets a vote on.
      scored: getSection(entry.section).scored,
    });
  }

  return plan;
}
