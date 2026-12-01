// Turning Likert answers into a trait profile — and keeping that profile out
// of the score.
//
// Framework-free so Vitest pins it under plain Node. The rules here are the
// ones that stop a work-style questionnaire quietly becoming a ranking.
//
// --- The governing rule ---
//
// A personality profile is not a measure of ability and must never behave
// like one. Concretely, in this module:
//
//   * Nothing returns points. There is no sum, no percentage, no total, and
//     no overall "personality score" to put in a column next to the marks.
//     `summarizeAssessmentScore` never sees these items, because
//     `isSectionScored("PERSONALITY")` is false and the scorer filters on
//     it. That is the enforcement point.
//
//   * There is no good end of any scale. Every band description is written
//     to be read either way round: low Agreeableness is "direct, holds a
//     position", not "difficult". A recruiter reading this should be unable
//     to tell which way they are supposed to prefer, because for most roles
//     there is no answer and for the rest it depends on the role.
//
//   * A trait with too few answers reports NOTHING rather than a score
//     computed from what happens to be there. Three items is not a scale,
//     and a number derived from three items looks exactly as authoritative
//     as one derived from six.
//
//   * The output carries its own limitation. `TraitProfile.caveat` is not
//     decoration — it travels with the data so a report cannot render the
//     bands without it. These items have no normative sample, so a band is
//     a position against the midpoint of the scale, NOT a percentile
//     against other people. Saying "70th percentile" here would be
//     fabricating a comparison that does not exist.

/** The five scales. Keys match the first character of a traitKey. */
export const TRAITS = [
  {
    key: "O",
    label: "Openness",
    /** What a HIGH score means, written neutrally. */
    high: "Drawn to new approaches and unfamiliar problems; likely to question an established method.",
    /** What a LOW score means, written just as neutrally. */
    low: "Prefers proven methods and settled routines; likely to deliver consistently on known work.",
    /** The interview question this profile actually earns you. */
    probe: "Tell me about a time you changed how something was done — and a time you decided not to.",
  },
  {
    key: "C",
    label: "Conscientiousness",
    high: "Plans ahead, checks work, keeps track of commitments.",
    low: "Works flexibly and moves quickly; less inclined to plan or to finish details before moving on.",
    probe: "Walk me through how you organised your last piece of work with a hard deadline.",
  },
  {
    key: "E",
    label: "Extraversion",
    high: "Energised by people; speaks up early and is comfortable presenting.",
    low: "Works best with focus and quiet; tends to listen first and think before contributing.",
    probe: "Describe the working environment where you have done your best work.",
  },
  {
    key: "A",
    label: "Agreeableness",
    high: "Cooperative and accommodating; prioritises a workable outcome for everyone.",
    low: "Direct and willing to hold a position; says plainly when they think something is wrong.",
    probe: "Tell me about a disagreement with a colleague and how it ended.",
  },
  {
    key: "S",
    label: "Emotional stability",
    high: "Stays steady when plans slip or feedback is critical.",
    low: "Feels setbacks more; may keep turning a problem over after the fact.",
    probe: "Tell me about a week at work that did not go to plan.",
  },
] as const;

export type TraitKey = (typeof TRAITS)[number]["key"];

const TRAIT_BY_KEY = new Map(TRAITS.map((t) => [t.key, t]));

export const LIKERT_POINTS = 5;

/**
 * Minimum answered items before a trait is reported at all.
 *
 * Four of the six drawn. Below that the mean is dominated by whichever
 * items the candidate happened to reach before the section's clock ran out,
 * and a trait band computed from two answers is indistinguishable on the
 * page from one computed from six.
 */
export const MIN_ITEMS_PER_TRAIT = 4;

export type PersonalityItem = {
  questionId: string;
  /** "C+" forward-keyed, "C-" reverse-keyed. */
  traitKey: string;
};

export type PersonalityResponse = {
  questionId: string;
  /** The chosen option index, 0-4. Empty/absent means unanswered. */
  selectedOptions: number[];
};

export type TraitResult = {
  key: string;
  label: string;
  /** Mean on the 1-5 scale, or null when too few items were answered. */
  mean: number | null;
  /** How many of this trait's items the candidate answered. */
  answered: number;
  /** How many were put in front of them. */
  total: number;
  /** "LOW" | "MODERATE" | "HIGH", or null when mean is null. */
  band: "LOW" | "MODERATE" | "HIGH" | null;
  /** Neutral prose for the band that was observed. Null when unreported. */
  description: string | null;
  /** The interview question this result suggests. Always present. */
  probe: string;
};

export type TraitProfile = {
  traits: TraitResult[];
  /** Whether enough of the questionnaire was answered to show anything. */
  reportable: boolean;
  /**
   * Travels with the data so no report can render bands without it. See the
   * module comment.
   */
  caveat: string;
};

export const PERSONALITY_CAVEAT =
  // Deliberately says neither "above" nor "below": the caveat travels with
  // the data and renders wherever the consuming UI puts it, so positional
  // wording goes stale the moment a panel is rearranged — as it already had.
  "This questionnaire is a structured conversation starter, not a validated psychometric test. Each band describes where an answer sat against the midpoint of the scale — they are not percentiles, and there is no normative sample behind them. No band is better or worse than another, and none of it should be used as a reason to accept or reject a candidate on its own.";

/**
 * Turns a 0-based option index into a 1-5 scale value, applying reverse
 * keying.
 *
 * Reverse keying is `(LIKERT_POINTS + 1) - value`, which is the standard
 * reflection and the reason a balanced draw matters: a candidate who marks
 * "Very accurate" on everything gets 5s on forward items and 1s on reverse
 * ones, landing at the midpoint on every trait — which is the correct
 * reading of an uninformative response set, rather than a maximal score on
 * all five.
 */
export function scoreLikert(optionIndex: number, traitKey: string): number | null {
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= LIKERT_POINTS) {
    return null;
  }
  const value = optionIndex + 1;
  return isReverseKeyed(traitKey) ? LIKERT_POINTS + 1 - value : value;
}

export function isReverseKeyed(traitKey: string): boolean {
  return traitKey.trim().endsWith("-");
}

export function traitKeyBase(traitKey: string): string {
  return traitKey.trim().charAt(0).toUpperCase();
}

/**
 * Builds the profile.
 *
 * Returns a result for every trait that had items, including traits with too
 * few answers — those report `mean: null` with the counts intact. Omitting
 * them would make an abandoned questionnaire look like a short one, and the
 * recruiter needs to see "0 of 6 answered" rather than a missing row.
 */
export function buildTraitProfile(
  items: readonly PersonalityItem[],
  responses: readonly PersonalityResponse[]
): TraitProfile {
  const byQuestion = new Map(responses.map((r) => [r.questionId, r]));

  const totals = new Map<string, { sum: number; answered: number; total: number }>();

  for (const item of items) {
    const base = traitKeyBase(item.traitKey);
    if (!TRAIT_BY_KEY.has(base as TraitKey)) continue;

    const bucket = totals.get(base) ?? { sum: 0, answered: 0, total: 0 };
    bucket.total += 1;

    const response = byQuestion.get(item.questionId);
    const picked = response?.selectedOptions?.[0];
    if (typeof picked === "number") {
      const value = scoreLikert(picked, item.traitKey);
      if (value !== null) {
        bucket.sum += value;
        bucket.answered += 1;
      }
    }

    totals.set(base, bucket);
  }

  const traits: TraitResult[] = [];
  for (const trait of TRAITS) {
    const bucket = totals.get(trait.key);
    if (!bucket) continue;

    const enough = bucket.answered >= MIN_ITEMS_PER_TRAIT;
    const mean = enough ? bucket.sum / bucket.answered : null;
    const band = mean === null ? null : bandFor(mean);

    traits.push({
      key: trait.key,
      label: trait.label,
      mean: mean === null ? null : Math.round(mean * 100) / 100,
      answered: bucket.answered,
      total: bucket.total,
      band,
      description:
        band === null ? null : band === "MODERATE" ? moderateDescription(trait) : band === "HIGH" ? trait.high : trait.low,
      probe: trait.probe,
    });
  }

  return {
    traits,
    reportable: traits.some((t) => t.mean !== null),
    caveat: PERSONALITY_CAVEAT,
  };
}

/**
 * Band thresholds on the 1-5 scale.
 *
 * Deliberately wide in the middle. With no normative sample the only honest
 * reference point is the scale's own midpoint, and a narrow MODERATE band
 * would sort most candidates into LOW or HIGH on the strength of a few
 * tenths — manufacturing a distinction the instrument cannot support. A
 * trait is only called out when the answers lean clearly one way.
 */
export const BAND_LOW_MAX = 2.6;
export const BAND_HIGH_MIN = 3.8;

export function bandFor(mean: number): "LOW" | "MODERATE" | "HIGH" {
  if (mean <= BAND_LOW_MAX) return "LOW";
  if (mean >= BAND_HIGH_MIN) return "HIGH";
  return "MODERATE";
}

function moderateDescription(trait: (typeof TRAITS)[number]): string {
  return `Answers sat near the middle of this scale — no clear lean either way. ${trait.label} is unlikely to be a distinguishing feature here.`;
}

/**
 * Whether a response set looks uninformative enough that the profile should
 * be presented with a warning rather than at face value.
 *
 * Two patterns, both of which make a profile worthless and neither of which
 * is an accusation:
 *   - Straight-lining: the same option on nearly every item. Usually means
 *     the candidate was clicking through, sometimes means they genuinely
 *     did not engage with the section.
 *   - Everything at the midpoint: no lean on any item.
 *
 * Reported as an observation about the DATA, not a judgement about the
 * person — exactly the rule interview-integrity.ts and
 * assessment-integrity.ts follow.
 */
export function detectUninformativeResponses(
  responses: readonly PersonalityResponse[]
): { straightLined: boolean; allMidpoint: boolean; note: string | null } {
  const picked = responses
    .map((r) => r.selectedOptions?.[0])
    .filter((v): v is number => typeof v === "number");

  if (picked.length < MIN_ITEMS_PER_TRAIT) {
    return { straightLined: false, allMidpoint: false, note: null };
  }

  const counts = new Map<number, number>();
  for (const value of picked) counts.set(value, (counts.get(value) ?? 0) + 1);
  const topCount = Math.max(...counts.values());

  const straightLined = topCount / picked.length >= 0.9;
  const midpoint = Math.floor(LIKERT_POINTS / 2);
  const allMidpoint = (counts.get(midpoint) ?? 0) / picked.length >= 0.8;

  const note = straightLined
    ? "Nearly every item got the same answer, so the profile below carries little information. This often means the section was clicked through rather than read."
    : allMidpoint
      ? "Almost every item was answered at the midpoint, so no trait shows a clear lean. The profile below is unlikely to tell you anything useful."
      : null;

  return { straightLined, allMidpoint, note };
}
