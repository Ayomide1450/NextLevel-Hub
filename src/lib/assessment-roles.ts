// What the ROLE section of an assessment is allowed to be made of.
//
// This module is the content strategy for the role-specific section only —
// the other three sections of the battery (English, quantitative,
// personality) are role-independent and come from fixed banks. See
// assessment-sections.ts for the battery as a whole.
//
// It is kept separate from the AI that writes the questions and from the
// engine that scores them. The split matters: the AI is told WHICH item
// types to produce and how many, and it cannot invent an eighth type or
// decide a sales role should be tested with a coding question. Generation is
// constrained by this file, not trusted to taste.
//
// Zero Next/Prisma imports, so it's importable from both client components
// (the recruiter's composer renders these labels) and plain-Node Vitest —
// the same constraint admin-roles.ts, pipeline.ts and interview-stage.ts
// carry, for the same reason.
//
// --- The HR position this encodes ---
//
// An assessment that decides whether someone gets a job has to be
// job-related, consistently administered, and explainable after the fact.
// Three consequences run through everything below:
//
//   1. The item mix is fixed per role family, so every candidate for a role
//      sits the same SHAPE of test, not just the same questions.
//   2. Every item declares the competency it tests (`skills` here, `skill`
//      on the question row), so a rejection can be traced to something the
//      job actually requires rather than to a number nobody can account for.
//   3. Nothing here produces a pass mark. Thresholds are a hiring decision
//      and belong to the company, not to this library.

/**
 * The seven item shapes, each declaring HOW it is scored. There is
 * deliberately no eighth.
 *
 * `scoring` replaced an earlier `objective: boolean`, because a boolean
 * could only express two of the three things that can happen to an answer:
 *
 *   AUTO   — checked against a stored key. No human, no model.
 *   RUBRIC — read by a person, with an AI suggestion to start from.
 *   TRAIT  — not marked at all; contributes to a personality profile.
 *
 * Collapsing TRAIT into "not objective" is what would make a work-style
 * questionnaire silently demand a rubric, and then silently acquire a score.
 */
export const ASSESSMENT_ITEM_TYPES = [
  {
    value: "MCQ_SINGLE",
    label: "Multiple choice",
    hint: "One correct option out of four.",
    scoring: "AUTO",
  },
  {
    value: "MCQ_MULTI",
    label: "Multiple choice (select all)",
    hint: "Several correct options; partial credit, never negative.",
    scoring: "AUTO",
  },
  {
    value: "CODE_SPOT_BUG",
    label: "Spot the bug",
    hint: "A snippet plus four candidate diagnoses — pick the real defect.",
    // Objective on purpose. The obvious design is a free-text "what's wrong
    // with this code?", but that is unscoreable at any scale and lands every
    // candidate's future on a model's reading of a paragraph. Offering four
    // plausible diagnoses tests the same thing — can they actually read the
    // code — and produces an answer that is either right or wrong. A
    // recruiter who wants the reasoning in prose adds a SHORT_TEXT item; the
    // two scoring paths stay separate rather than being mixed in one item.
    scoring: "AUTO",
  },
  {
    value: "SHORT_TEXT",
    label: "Short written answer",
    hint: "A few sentences, scored against a reference answer.",
    scoring: "RUBRIC",
  },
  {
    value: "CODE_WRITE",
    label: "Write code",
    hint: "Write or correct code in an editor, scored by reading it.",
    // Nothing in this app executes candidate code. There is no sandbox, and
    // adding one to score a 30-minute screening test would be the single
    // largest security surface in the product. So CODE_WRITE is scored on
    // what the answer demonstrates, and the rubric says so plainly — which
    // also keeps the question honest: "show me how you'd approach this" is
    // answerable without a test runner, "make these tests pass" is not.
    scoring: "RUBRIC",
  },
  {
    value: "SCENARIO",
    label: "Scenario / judgement",
    hint: "A realistic situation from the role; scored against a rubric.",
    // Situational judgement is the workhorse of non-technical assessment and
    // the best-validated predictor available for roles where there is no
    // code to read. It is also the only item type every family can use.
    scoring: "RUBRIC",
  },
  {
    value: "LIKERT_5",
    label: "Work-style statement",
    hint: "A statement rated on a five-point accuracy scale. Never marked.",
    // The personality section's only item type. TRAIT rather than RUBRIC is
    // the whole point: it has no answer key AND no rubric, because there is
    // nothing to be right about. See assessment-personality.ts.
    scoring: "TRAIT",
  },
] as const;

export type AssessmentItemType = (typeof ASSESSMENT_ITEM_TYPES)[number]["value"];
export type ItemScoringMode = (typeof ASSESSMENT_ITEM_TYPES)[number]["scoring"];

const ITEM_TYPE_VALUES = new Set<string>(ASSESSMENT_ITEM_TYPES.map((t) => t.value));

export function isAssessmentItemType(value: unknown): value is AssessmentItemType {
  return typeof value === "string" && ITEM_TYPE_VALUES.has(value);
}

const SCORING_BY_TYPE = new Map<string, ItemScoringMode>(
  ASSESSMENT_ITEM_TYPES.map((t) => [t.value, t.scoring])
);

/**
 * How an answer to this item type gets marked.
 *
 * The one place the distinction is defined. Scoring, generation, the
 * candidate payload builder and the report all ask this rather than keeping
 * their own list, so adding an item type can't leave one of them behind.
 * Unknown types fall back to RUBRIC — a human looking at something
 * unrecognised is the safe outcome; auto-marking it would invent a result.
 */
export function itemTypeScoring(type: string): ItemScoringMode {
  return SCORING_BY_TYPE.get(type) ?? "RUBRIC";
}

/** Whether this item type can be scored deterministically from a stored key. */
export function isObjectiveItemType(type: string): boolean {
  return itemTypeScoring(type) === "AUTO";
}

/**
 * Whether this item carries no marks at all.
 *
 * Distinct from "not objective": a TRAIT item is not unscored-pending-review,
 * it is outside the score entirely and must never reach the rubric scorer or
 * the total.
 */
export function isTraitItemType(type: string): boolean {
  return itemTypeScoring(type) === "TRAIT";
}

/** Item types that carry `options` the candidate picks from. */
export function itemTypeUsesOptions(type: string): boolean {
  return (
    type === "MCQ_SINGLE" || type === "MCQ_MULTI" || type === "CODE_SPOT_BUG" || type === "LIKERT_5"
  );
}

/** Item types that must carry a `rubric` — an unrubriced free-text item is unscoreable. */
export function itemTypeNeedsRubric(type: string): boolean {
  return itemTypeScoring(type) === "RUBRIC";
}

/** Item types that show a code snippet. */
export function itemTypeUsesCode(type: string): boolean {
  return type === "CODE_SPOT_BUG" || type === "CODE_WRITE";
}

const ITEM_TYPE_LABELS: Record<string, string> = Object.fromEntries(
  ASSESSMENT_ITEM_TYPES.map((t) => [t.value, t.label])
);

/** Falls back to the raw value rather than throwing, same as interviewStageLabel. */
export function itemTypeLabel(type: string): string {
  return ITEM_TYPE_LABELS[type] ?? type;
}

export type ItemMixEntry = { type: AssessmentItemType; count: number };

export type AssessmentRoleFamily = {
  value: string;
  label: string;
  /** Shown in the recruiter's family picker. */
  hint: string;
  /**
   * Lowercase substrings matched against the role title, then the job
   * description. Order within the array doesn't matter; order of the
   * families themselves does — see inferRoleFamily.
   */
  keywords: string[];
  /**
   * The competencies this family's questions must test. Passed to the
   * generator as the menu to draw `skill` from, which is what keeps
   * generated questions job-related instead of merely on-topic.
   */
  skills: string[];
  /** Fixed shape of the test. Sums to the question count. */
  itemMix: ItemMixEntry[];
  /**
   * Time allowed. Set from the item mix, not from a round number: reading a
   * snippet and choosing a diagnosis is ~2 minutes, a scenario answered in
   * prose is ~6, and a test that can't be finished measures typing speed.
   */
  defaultDurationSeconds: number;
  /** Language hint for code items. Null for families with none. */
  codeLanguage: string | null;
};

// Ordered MOST SPECIFIC FIRST. inferRoleFamily returns the first match, so
// "frontend engineer" must be able to beat the generic software family, and
// "sales engineer" must not be read as an engineer. Any family that would
// swallow another's titles goes below it.
export const ASSESSMENT_ROLE_FAMILIES: readonly AssessmentRoleFamily[] = [
  {
    value: "FRONTEND",
    label: "Frontend engineering",
    hint: "React/CSS defect spotting, rendering semantics, accessibility.",
    keywords: [
      "frontend",
      "front-end",
      "front end",
      "react",
      "nextjs",
      "next.js",
      "vue",
      "angular",
      "svelte",
      "ui engineer",
      "ui developer",
      "web developer",
      "javascript developer",
      "typescript developer",
    ],
    skills: [
      "React state and effects",
      "CSS layout",
      "JavaScript semantics",
      "accessibility",
      "browser rendering and performance",
      "component API design",
    ],
    itemMix: [
      { type: "CODE_SPOT_BUG", count: 4 },
      { type: "MCQ_SINGLE", count: 3 },
      { type: "CODE_WRITE", count: 1 },
      { type: "SHORT_TEXT", count: 2 },
    ],
    defaultDurationSeconds: 28 * 60,
    codeLanguage: "tsx",
  },
  {
    value: "BACKEND",
    label: "Backend engineering",
    hint: "N+1 queries, race conditions, injection, API design.",
    keywords: [
      "backend",
      "back-end",
      "back end",
      "api engineer",
      "node developer",
      "python developer",
      "django",
      "rails",
      "golang",
      "java developer",
      "server engineer",
      "microservices",
    ],
    skills: [
      "data access and query efficiency",
      "concurrency and race conditions",
      "input validation and injection",
      "API and schema design",
      "error handling and idempotency",
      "caching",
    ],
    itemMix: [
      { type: "CODE_SPOT_BUG", count: 4 },
      { type: "MCQ_SINGLE", count: 3 },
      { type: "SHORT_TEXT", count: 2 },
      { type: "SCENARIO", count: 1 },
    ],
    defaultDurationSeconds: 28 * 60,
    codeLanguage: "ts",
  },
  {
    value: "DEVOPS",
    label: "DevOps / infrastructure",
    hint: "Pipeline and config defects, incident judgement.",
    keywords: [
      "devops",
      "sre",
      "site reliability",
      "platform engineer",
      "infrastructure",
      "kubernetes",
      "terraform",
      "cloud engineer",
    ],
    skills: [
      "CI/CD pipelines",
      "infrastructure as code",
      "observability",
      "incident response",
      "secrets and access control",
      "scaling and cost",
    ],
    itemMix: [
      { type: "CODE_SPOT_BUG", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
      { type: "SCENARIO", count: 2 },
      { type: "SHORT_TEXT", count: 1 },
    ],
    defaultDurationSeconds: 28 * 60,
    codeLanguage: "yaml",
  },
  {
    value: "MOBILE",
    label: "Mobile engineering",
    hint: "Lifecycle and state defects, platform constraints.",
    keywords: [
      "mobile",
      "ios",
      "android",
      "swift",
      "kotlin",
      "flutter",
      "react native",
    ],
    skills: [
      "app lifecycle",
      "state management",
      "offline and networking",
      "platform constraints",
      "memory and performance",
      "release and permissions",
    ],
    itemMix: [
      { type: "CODE_SPOT_BUG", count: 4 },
      { type: "MCQ_SINGLE", count: 3 },
      { type: "CODE_WRITE", count: 1 },
      { type: "SHORT_TEXT", count: 2 },
    ],
    defaultDurationSeconds: 28 * 60,
    codeLanguage: "kotlin",
  },
  {
    value: "DATA",
    label: "Data & analytics",
    hint: "Reading a table, SQL, and spotting a flawed conclusion.",
    keywords: [
      "data analyst",
      "data scientist",
      "analytics",
      "business intelligence",
      "data engineer",
      "sql",
      "machine learning",
      "ml engineer",
      "statistician",
    ],
    skills: [
      "SQL and query logic",
      "reading and summarising data",
      "statistical reasoning",
      "metric definition",
      "data quality",
      "communicating a finding",
    ],
    itemMix: [
      { type: "CODE_SPOT_BUG", count: 3 },
      { type: "MCQ_SINGLE", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "SCENARIO", count: 1 },
    ],
    defaultDurationSeconds: 29 * 60,
    codeLanguage: "sql",
  },
  {
    value: "PRODUCT",
    label: "Product management",
    hint: "Prioritisation, metric definition, written clarity.",
    keywords: [
      "product manager",
      "product owner",
      "product lead",
      "programme manager",
      "program manager",
      "technical product",
    ],
    skills: [
      "prioritisation and trade-offs",
      "metric definition",
      "writing requirements",
      "stakeholder judgement",
      "user research reasoning",
      "scoping under constraint",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  {
    value: "DESIGN",
    label: "Design / UX",
    hint: "Heuristic critique, flow reasoning, spotting a usability failure.",
    keywords: [
      "designer",
      "ux",
      "ui designer",
      "product design",
      "visual design",
      "interaction design",
      "graphic design",
    ],
    skills: [
      "usability heuristics",
      "visual hierarchy",
      "flow and information architecture",
      "accessibility",
      "design critique",
      "handoff and specification",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  {
    value: "SALES",
    label: "Sales & business development",
    hint: "Answering a real objection, discounting judgement.",
    keywords: [
      "sales",
      "account executive",
      "business development",
      "account manager",
      "sales development",
      "sdr",
      "bdr",
      "partnerships",
      "revenue",
    ],
    skills: [
      "objection handling",
      "qualification and discovery",
      "written outreach",
      "negotiation and discounting",
      "pipeline judgement",
      "working with a quota",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  {
    value: "SUPPORT",
    label: "Customer support & success",
    hint: "Replying to an upset customer — tone and policy together.",
    keywords: [
      "customer support",
      "customer service",
      "customer success",
      "support agent",
      "help desk",
      "helpdesk",
      "technical support",
      "client services",
    ],
    skills: [
      "tone under pressure",
      "policy application",
      "troubleshooting and triage",
      "written clarity",
      "escalation judgement",
      "expectation setting",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  {
    value: "MARKETING",
    label: "Marketing & content",
    hint: "Critique a headline, read a funnel, write the copy.",
    keywords: [
      "marketing",
      "growth",
      "seo",
      "content marketing",
      "brand",
      "social media",
      "copywriter",
      "communications",
      "demand generation",
    ],
    skills: [
      "positioning and messaging",
      "copy craft",
      "funnel and channel reasoning",
      "audience segmentation",
      "measurement and attribution",
      "brand judgement",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  {
    value: "FINANCE",
    label: "Finance & accounting",
    hint: "Spot the error in a reconciliation, interpret a statement.",
    keywords: [
      "finance",
      "accountant",
      "accounting",
      "financial analyst",
      "bookkeeper",
      "audit",
      "treasury",
      "payroll",
      "fp&a",
    ],
    skills: [
      "reconciliation and controls",
      "reading financial statements",
      "variance analysis",
      "accounting treatment",
      "accuracy under volume",
      "explaining numbers to non-finance",
    ],
    itemMix: [
      { type: "MCQ_SINGLE", count: 5 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "SCENARIO", count: 2 },
    ],
    defaultDurationSeconds: 30 * 60,
    codeLanguage: null,
  },
  {
    value: "PEOPLE",
    label: "HR / recruiting / people",
    hint: "A hiring dilemma, a screening call, a difficult message.",
    keywords: [
      "human resources",
      "hr ",
      "recruiter",
      "recruiting",
      "talent acquisition",
      "people operations",
      "people partner",
      "hr business partner",
      "learning and development",
    ],
    skills: [
      "hiring judgement and fairness",
      "employee relations",
      "confidentiality",
      "written communication to candidates",
      "policy and compliance",
      "stakeholder management",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  {
    value: "OPERATIONS",
    label: "Operations & administration",
    hint: "Process gaps, conflicting priorities, scheduling conflicts.",
    keywords: [
      "operations",
      "logistics",
      "supply chain",
      "administrator",
      "office manager",
      "executive assistant",
      "project coordinator",
      "project manager",
      "procurement",
    ],
    skills: [
      "process design and gaps",
      "prioritisation under conflict",
      "attention to detail",
      "vendor and stakeholder coordination",
      "documentation",
      "escalation judgement",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 2 },
      { type: "MCQ_SINGLE", count: 5 },
    ],
    defaultDurationSeconds: 31 * 60,
    codeLanguage: null,
  },
  {
    value: "WRITING",
    label: "Writing & editorial",
    hint: "Edit a flawed passage; judge accuracy and style.",
    keywords: [
      "writer",
      "editor",
      "editorial",
      "journalist",
      "technical writer",
      "documentation",
      "proofreader",
    ],
    skills: [
      "editing and concision",
      "accuracy and fact discipline",
      "structure and flow",
      "audience and register",
      "grammar and style",
      "headline and summary craft",
    ],
    itemMix: [
      { type: "SHORT_TEXT", count: 4 },
      { type: "SCENARIO", count: 2 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 32 * 60,
    codeLanguage: null,
  },
  {
    value: "SOFTWARE_GENERAL",
    label: "Software engineering (general)",
    hint: "Mixed frontend/backend defect spotting and design reasoning.",
    // Below every specific engineering family on purpose: these keywords are
    // substrings of most of them ("software engineer", "full stack
    // developer"), so matching this first would make FRONTEND and BACKEND
    // unreachable.
    keywords: [
      "software engineer",
      "software developer",
      "full stack",
      "fullstack",
      "full-stack",
      "programmer",
      "engineer",
      "developer",
    ],
    skills: [
      "reading unfamiliar code",
      "data modelling",
      "error handling",
      "testing judgement",
      "performance reasoning",
      "API design",
    ],
    itemMix: [
      { type: "CODE_SPOT_BUG", count: 4 },
      { type: "MCQ_SINGLE", count: 3 },
      { type: "CODE_WRITE", count: 1 },
      { type: "SHORT_TEXT", count: 1 },
      { type: "SCENARIO", count: 1 },
    ],
    defaultDurationSeconds: 30 * 60,
    codeLanguage: "ts",
  },
  {
    value: "GENERAL",
    label: "General / other",
    hint: "Judgement and written exercises drawn straight from the job description.",
    // The fallback, and genuinely usable rather than a stub: situational
    // judgement plus a written exercise derived from the JD is a defensible
    // assessment for any role, which is what makes it safe to default to
    // when inference finds nothing.
    keywords: [],
    skills: [
      "role-specific judgement",
      "written communication",
      "prioritisation",
      "attention to detail",
      "problem solving",
      "working with others",
    ],
    itemMix: [
      { type: "SCENARIO", count: 3 },
      { type: "SHORT_TEXT", count: 3 },
      { type: "MCQ_SINGLE", count: 4 },
    ],
    defaultDurationSeconds: 33 * 60,
    codeLanguage: null,
  },
  // No `as const` here, unlike ASSESSMENT_ITEM_TYPES: these entries are
  // already typed by AssessmentRoleFamily, and freezing them into readonly
  // tuples would stop `keywords`/`itemMix` satisfying their own array types.
];

export const DEFAULT_ROLE_FAMILY = "GENERAL";

const FAMILY_BY_VALUE = new Map(ASSESSMENT_ROLE_FAMILIES.map((f) => [f.value, f]));

export function isRoleFamily(value: unknown): boolean {
  return typeof value === "string" && FAMILY_BY_VALUE.has(value);
}

/**
 * Resolves a stored family value, falling back to GENERAL rather than
 * throwing — a row written by a future version of this file must not break
 * an existing report, the same contract interviewStageLabel has.
 */
export function getRoleFamily(value: string | null | undefined): AssessmentRoleFamily {
  return FAMILY_BY_VALUE.get(value ?? "") ?? FAMILY_BY_VALUE.get(DEFAULT_ROLE_FAMILY)!;
}

/**
 * Picks the family for a role from its title, falling back to the job
 * description, then to GENERAL.
 *
 * The title is checked first and on its own: a frontend job description
 * mentions "API" and a backend one mentions "React", so scanning both at
 * once makes the specific families race each other on incidental words. The
 * description is only consulted when the title said nothing useful at all
 * ("Engineer II", "Associate").
 *
 * This is a SUGGESTION — the recruiter sees the chosen family and can change
 * it before anything is generated. It never silently decides what a
 * candidate is tested on.
 */
export function inferRoleFamily(roleTitle: string, jobDescription?: string | null): string {
  const title = ` ${(roleTitle ?? "").toLowerCase()} `;
  for (const family of ASSESSMENT_ROLE_FAMILIES) {
    if (family.keywords.some((k) => title.includes(k))) return family.value;
  }

  const jd = ` ${(jobDescription ?? "").toLowerCase()} `;
  if (jd.trim()) {
    for (const family of ASSESSMENT_ROLE_FAMILIES) {
      if (family.keywords.some((k) => jd.includes(k))) return family.value;
    }
  }

  return DEFAULT_ROLE_FAMILY;
}

/** Total questions in a family's fixed mix. */
export function questionCountFor(family: AssessmentRoleFamily): number {
  return family.itemMix.reduce((sum, entry) => sum + entry.count, 0);
}

// Every item is worth the same 10 points. Weighting items against each other
// is a real technique, but it needs validation evidence this product does not
// have, and an unexplainable weighting is worse than a flat one when a
// candidate asks how they were scored.
export const POINTS_PER_ITEM = 10;

export function maxScoreFor(family: AssessmentRoleFamily): number {
  return questionCountFor(family) * POINTS_PER_ITEM;
}

// Bounds on what a recruiter may set by hand. The floor exists because a
// timed test below ~5 minutes measures reading speed; the ceiling because
// anything past 90 minutes is a take-home wearing a countdown, and should be
// sent as one.
export const MIN_DURATION_SECONDS = 5 * 60;
export const MAX_DURATION_SECONDS = 90 * 60;

// Accommodation ceiling. 100% extra time is the widest adjustment commonly
// granted for a documented need, and the column is separate from the
// standard duration precisely so the report shows both numbers.
export const MAX_EXTRA_TIME_SECONDS = 90 * 60;

export function clampDurationSeconds(seconds: number): number {
  if (!Number.isFinite(seconds)) return MIN_DURATION_SECONDS;
  return Math.min(MAX_DURATION_SECONDS, Math.max(MIN_DURATION_SECONDS, Math.round(seconds)));
}

export function clampExtraTimeSeconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.min(MAX_EXTRA_TIME_SECONDS, Math.round(seconds));
}

/**
 * How long the candidate actually gets. The one definition of this sum —
 * routes, the countdown payload and the report all call it, so the standard
 * duration and an accommodation can never be added up two different ways.
 */
export function totalAllowedSeconds(args: {
  durationSeconds: number | null;
  extraTimeSeconds?: number | null;
}): number {
  const base = clampDurationSeconds(args.durationSeconds ?? MIN_DURATION_SECONDS);
  return base + clampExtraTimeSeconds(args.extraTimeSeconds ?? 0);
}
