// The work-style questionnaire: a Big Five trait inventory.
//
// 40 items, 30 drawn per paper. Not scored. See
// assessment-personality.ts for the scoring model and for why "not scored"
// is enforced rather than merely intended.
//
// --- What this is, stated accurately ---
//
// A Big Five (OCEAN) self-report inventory in the style of the public-domain
// International Personality Item Pool markers: short first-person
// statements, a five-point accuracy scale, half the items per trait keyed in
// reverse.
//
// It is NOT a normed or validated psychometric instrument. These items were
// written for this product; they have no published reliability
// coefficients, no normative sample, and no criterion-validity evidence.
// That limitation is carried into the report in those words, because a trait
// profile presented without it invites exactly the over-reading it cannot
// support. If a company needs a defensible, normed personality measure for
// a selection decision, they need a licensed instrument administered by
// someone qualified to interpret it — not this.
//
// What it IS good for: a structured, consistent prompt for the interview.
// "Your profile suggests you prefer to plan well ahead — tell me about a
// time that worked against you" is a better question than anything a
// recruiter improvises, and it does not require the instrument to be
// predictive.
//
// --- Four authoring rules, all of them load-bearing ---
//
//   1. **Reverse-keyed items are mandatory and balanced.** Every trait draws
//      exactly three forward and three reverse items, guaranteed by the
//      blueprint rather than by luck of the draw. Without reverse keying, a
//      candidate who agrees with everything (acquiescence bias is real and
//      large) scores maximally on all five traits and the profile is
//      meaningless.
//
//   2. **Nothing here may function as a health inquiry.** Published
//      neuroticism items routinely ask about low mood, panic and mood
//      swings. In a questionnaire attached to a job application those are,
//      in substance, disability-related questions — which is both unlawful
//      in many jurisdictions and indefensible generally. Every item on the
//      stability scale is therefore framed as an observable reaction to a
//      WORK situation ("I stay calm when a deadline slips"), never as a
//      mood, symptom, or frequency of feeling. The scale is named Emotional
//      Stability and keyed so that higher is calmer, rather than named
//      Neuroticism and keyed so that higher is worse.
//
//   3. **No item touches a protected characteristic or anything adjacent
//      to one.** Nothing about religion, politics, family, origin, age,
//      health, or personal life outside work.
//
//   4. **Every item is answerable about work.** The stem is "at work", so a
//      candidate is not asked to disclose how they behave at home in order
//      to be considered for a job.

import type { Bank } from "@/lib/assessment-bank";

/**
 * The shared stem, shown once above the section rather than repeated on
 * every item.
 */
export const PERSONALITY_STEM =
  "Describe yourself as you generally are at work — not as you would like to be, and not as you think an employer wants you to be.";

/**
 * The five-point accuracy scale. Order is meaningful, so these options are
 * never shuffled (see shuffleOptions in assessment-bank.ts).
 *
 * An odd number of points with a true midpoint, deliberately: forcing a
 * choice on an item that genuinely does not apply produces noise, not
 * decisiveness.
 */
export const LIKERT_OPTIONS = [
  "Very inaccurate",
  "Moderately inaccurate",
  "Neither accurate nor inaccurate",
  "Moderately accurate",
  "Very accurate",
];

// Keying direction is part of the category, not just the item, so the
// blueprint can guarantee a balanced draw. Three forward + three reverse per
// trait = 30 items.
export const PERSONALITY_BLUEPRINT = {
  OPENNESS_POS: 3,
  OPENNESS_NEG: 3,
  CONSCIENTIOUSNESS_POS: 3,
  CONSCIENTIOUSNESS_NEG: 3,
  EXTRAVERSION_POS: 3,
  EXTRAVERSION_NEG: 3,
  AGREEABLENESS_POS: 3,
  AGREEABLENESS_NEG: 3,
  STABILITY_POS: 3,
  STABILITY_NEG: 3,
} as const;

function likert(
  id: string,
  category: string,
  traitKey: string,
  prompt: string
) {
  return {
    id,
    type: "LIKERT_5" as const,
    category,
    // The trait name doubles as the `skill` on the stored row, so the
    // report can group items without a second lookup table.
    skill: traitKey.slice(0, -1),
    traitKey,
    prompt,
    options: LIKERT_OPTIONS,
    correctOptions: [],
  };
}

export const PERSONALITY_BANK: Bank = {
  version: "pe-1",
  blueprint: PERSONALITY_BLUEPRINT,
  items: [
    // --- Openness to experience ----------------------------------------
    likert("PE-O-001", "OPENNESS_POS", "O+", "I enjoy work that requires me to learn something new."),
    likert("PE-O-002", "OPENNESS_POS", "O+", "I like to look for a better way of doing a routine task."),
    likert("PE-O-003", "OPENNESS_POS", "O+", "I am comfortable working on a problem nobody has solved before."),
    likert("PE-O-004", "OPENNESS_POS", "O+", "I am interested in parts of the business outside my own role."),
    likert("PE-O-005", "OPENNESS_NEG", "O-", "I prefer tasks where the method is already decided for me."),
    likert("PE-O-006", "OPENNESS_NEG", "O-", "I would rather use an approach I know well than try an unfamiliar one."),
    likert("PE-O-007", "OPENNESS_NEG", "O-", "I find discussions about ideas less useful than getting on with the work."),
    likert("PE-O-008", "OPENNESS_NEG", "O-", "I prefer my work to stay much the same from week to week."),

    // --- Conscientiousness ---------------------------------------------
    likert("PE-C-001", "CONSCIENTIOUSNESS_POS", "C+", "I check my work carefully before I hand it over."),
    likert("PE-C-002", "CONSCIENTIOUSNESS_POS", "C+", "I plan my tasks in advance rather than deciding as I go."),
    likert("PE-C-003", "CONSCIENTIOUSNESS_POS", "C+", "I keep my commitments even when nobody is checking."),
    likert("PE-C-004", "CONSCIENTIOUSNESS_POS", "C+", "I keep my files and notes organised enough that others could find things."),
    likert("PE-C-005", "CONSCIENTIOUSNESS_NEG", "C-", "I leave things until close to the deadline."),
    likert("PE-C-006", "CONSCIENTIOUSNESS_NEG", "C-", "I lose track of small commitments I have made."),
    likert("PE-C-007", "CONSCIENTIOUSNESS_NEG", "C-", "I would rather move on to the next thing than finish the details of the last one."),
    likert("PE-C-008", "CONSCIENTIOUSNESS_NEG", "C-", "I start tasks without reading the instructions all the way through."),

    // --- Extraversion ---------------------------------------------------
    //
    // Keyed as a PREFERENCE, never as a competence. An introverted profile
    // is not a worse profile, and items like "I am bad at talking to
    // people" would make it read as one.
    likert("PE-E-001", "EXTRAVERSION_POS", "E+", "I speak up early in group discussions."),
    likert("PE-E-002", "EXTRAVERSION_POS", "E+", "I find it energising to spend most of my day with other people."),
    likert("PE-E-003", "EXTRAVERSION_POS", "E+", "I am comfortable introducing myself to people I do not know."),
    likert("PE-E-004", "EXTRAVERSION_POS", "E+", "I would volunteer to present my team's work to a large group."),
    likert("PE-E-005", "EXTRAVERSION_NEG", "E-", "I do my best thinking on my own rather than in a group."),
    likert("PE-E-006", "EXTRAVERSION_NEG", "E-", "I prefer to listen to a discussion before contributing to it."),
    likert("PE-E-007", "EXTRAVERSION_NEG", "E-", "A day of back-to-back meetings leaves me drained."),
    likert("PE-E-008", "EXTRAVERSION_NEG", "E-", "I would rather write my thoughts down than talk them through."),

    // --- Agreeableness --------------------------------------------------
    //
    // The reverse items here are framed around DIRECTNESS and holding a
    // position, not around hostility. Low agreeableness is a real and often
    // valuable work style — a negotiator or an auditor who scores low is
    // not thereby a problem — and items about being rude or unhelpful would
    // turn the low end of the scale into an accusation.
    likert("PE-A-001", "AGREEABLENESS_POS", "A+", "I go out of my way to help a colleague who is behind."),
    likert("PE-A-002", "AGREEABLENESS_POS", "A+", "I try to understand the other side before disagreeing."),
    likert("PE-A-003", "AGREEABLENESS_POS", "A+", "I give colleagues the benefit of the doubt when something goes wrong."),
    likert("PE-A-004", "AGREEABLENESS_POS", "A+", "I would rather reach an outcome everyone accepts than win the argument."),
    likert("PE-A-005", "AGREEABLENESS_NEG", "A-", "I say directly when I think an idea is wrong, even in front of others."),
    likert("PE-A-006", "AGREEABLENESS_NEG", "A-", "I hold my position in a disagreement until I see a better argument."),
    likert("PE-A-007", "AGREEABLENESS_NEG", "A-", "I would rather be accurate than tactful when the two conflict."),
    likert("PE-A-008", "AGREEABLENESS_NEG", "A-", "I question a decision I disagree with rather than get behind it."),

    // --- Emotional stability -------------------------------------------
    //
    // Every item is a reaction to a SITUATION at work. None asks about a
    // mood, a feeling's frequency, or anything a clinician would recognise
    // as a symptom. See authoring rule 2 at the top of this file — this is
    // the scale that rule exists for.
    likert("PE-S-001", "STABILITY_POS", "S+", "I stay calm when a deadline slips unexpectedly."),
    likert("PE-S-002", "STABILITY_POS", "S+", "I can keep working effectively on a day when things keep going wrong."),
    likert("PE-S-003", "STABILITY_POS", "S+", "I take critical feedback on my work without it affecting the rest of my day."),
    likert("PE-S-004", "STABILITY_POS", "S+", "I make decisions steadily when a situation is urgent."),
    likert("PE-S-005", "STABILITY_NEG", "S-", "I keep turning over a mistake I made at work after the matter is closed."),
    likert("PE-S-006", "STABILITY_NEG", "S-", "A difficult conversation at work puts me off my stride for a while afterwards."),
    likert("PE-S-007", "STABILITY_NEG", "S-", "I find it hard to switch off from a problem I have not finished solving."),
    likert("PE-S-008", "STABILITY_NEG", "S-", "Competing demands from several people make it hard for me to think clearly."),
  ],
};
