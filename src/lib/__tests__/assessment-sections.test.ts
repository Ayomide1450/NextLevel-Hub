import { describe, it, expect } from "vitest";
import {
  ASSESSMENT_SECTIONS,
  DEFAULT_SECTIONS,
  MAX_SECTION_SECONDS,
  MIN_SECTION_SECONDS,
  SECTION_ORDER,
  buildSectionPlan,
  getSection,
  isSectionScored,
  normalizeSections,
  parseSectionPlan,
  planScoredItems,
  planTotalItems,
  planTotalSeconds,
} from "@/lib/assessment-sections";
import {
  BATTERY_SLACK_SECONDS,
  batteryDeadlineFor,
  canAcceptSectionAnswer,
  isLastSection,
  isSectionOpen,
  resolveCurrentSection,
  sectionAllowances,
  totalAllowedSecondsForDisplay,
  sectionDeadlineFor,
  sectionRemainingSeconds,
  sectionTimedOut,
} from "@/lib/assessment-timer";

const fullPlan = buildSectionPlan({ sections: DEFAULT_SECTIONS });

describe("the battery's shape", () => {
  it("is four sections in a fixed order, role last", () => {
    expect(SECTION_ORDER).toEqual(["ENGLISH", "QUANTITATIVE", "PERSONALITY", "ROLE"]);
    // Role last on purpose: it is the section the hiring decision actually
    // rests on, so the aptitude sections must not eat the attention the
    // candidate brings to it.
    expect(SECTION_ORDER[SECTION_ORDER.length - 1]).toBe("ROLE");
  });

  it("asks a lot more than the seven questions the old single-section test did", () => {
    // The whole reason the battery exists. A 30-minute test of 7 questions
    // is too thin to say much about anyone.
    expect(planTotalItems(fullPlan)).toBeGreaterThanOrEqual(60);
  });

  it("times every section inside sane bounds", () => {
    for (const entry of fullPlan) {
      expect(entry.durationSeconds, entry.section).toBeGreaterThanOrEqual(MIN_SECTION_SECONDS);
      expect(entry.durationSeconds, entry.section).toBeLessThanOrEqual(MAX_SECTION_SECONDS);
    }
  });

  it("paces each section against published aptitude-test norms", () => {
    // Verbal reasoning is normally administered at 30-75 seconds an item,
    // numerical at 45-90 (the arithmetic is slower because each item means
    // reading a table first). These assertions are the record of that
    // research — if someone retimes a section, one of them should fail and
    // make them justify it.
    const perItem = (section: string) => {
      const entry = fullPlan.find((e) => e.section === section)!;
      return entry.durationSeconds / entry.itemCount;
    };

    expect(perItem("ENGLISH")).toBeGreaterThanOrEqual(30);
    expect(perItem("ENGLISH")).toBeLessThanOrEqual(75);
    expect(perItem("QUANTITATIVE")).toBeGreaterThanOrEqual(45);
    expect(perItem("QUANTITATIVE")).toBeLessThanOrEqual(90);
    // Personality inventories are conventionally untimed. We cannot leave a
    // section untimed inside a server-enforced battery, so the allowance is
    // generous instead — comfortably more than the ~12s an item a Likert
    // statement actually takes, so nobody reading at a normal pace feels it.
    expect(perItem("PERSONALITY")).toBeGreaterThanOrEqual(12);
  });

  it("marks exactly one section as unscored", () => {
    const unscored = ASSESSMENT_SECTIONS.filter((s) => !s.scored);
    expect(unscored.map((s) => s.value)).toEqual(["PERSONALITY"]);
    expect(isSectionScored("PERSONALITY")).toBe(false);
    expect(isSectionScored("ROLE")).toBe(true);
  });

  it("generates only the role section with AI", () => {
    // The answer to "what happens when an AI provider is down?" — three of
    // four sections never call one, and the fourth is generated once,
    // recruiter-side, before anything is sent.
    const generated = ASSESSMENT_SECTIONS.filter((s) => s.aiGenerated);
    expect(generated.map((s) => s.value)).toEqual(["ROLE"]);
  });

  it("tells the candidate the work-style section is not marked, in its own blurb", () => {
    // A self-report inventory answered strategically is worthless, and the
    // biggest driver of strategic answering is believing it is marked.
    const personality = getSection("PERSONALITY");
    expect(personality.candidateBlurb.toLowerCase()).toContain("not marked");
    expect(personality.candidateBlurb.toLowerCase()).toContain("no right or wrong");
  });

  it("excludes the unscored items from the score's denominator", () => {
    // Counting 30 unscored work-style statements into a maximum would make
    // every candidate's percentage look like a catastrophe.
    expect(planScoredItems(fullPlan)).toBeLessThan(planTotalItems(fullPlan));
    expect(planTotalItems(fullPlan) - planScoredItems(fullPlan)).toBe(30);
  });
});

describe("normalizeSections", () => {
  it("imposes the sitting order rather than trusting the caller's", () => {
    // The stored array is whatever a recruiter's checkboxes produced; the
    // sequence is a design decision, not a preference.
    expect(normalizeSections(["ROLE", "PERSONALITY", "ENGLISH"])).toEqual([
      "ENGLISH",
      "PERSONALITY",
      "ROLE",
    ]);
  });

  it("drops repeats and anything unrecognised", () => {
    expect(normalizeSections(["ROLE", "ROLE", "NONSENSE", 42, null])).toEqual(["ROLE"]);
  });

  it("returns nothing for nothing", () => {
    expect(normalizeSections(null)).toEqual([]);
    expect(normalizeSections([])).toEqual([]);
  });
});

describe("buildSectionPlan", () => {
  it("falls back to the full battery when no sections are chosen", () => {
    expect(buildSectionPlan({ sections: [] }).map((e) => e.section)).toEqual([...SECTION_ORDER]);
  });

  it("takes the role section's item count and duration from the role family", () => {
    const plan = buildSectionPlan({
      sections: ["ROLE"],
      roleItemCount: 10,
      roleDurationSeconds: 28 * 60,
    });
    expect(plan).toEqual([
      { section: "ROLE", itemCount: 10, durationSeconds: 28 * 60, scored: true },
    ]);
  });

  it("honours a per-section duration override", () => {
    const plan = buildSectionPlan({
      sections: ["ENGLISH"],
      durationOverrides: { ENGLISH: 7 * 60 },
    });
    expect(plan[0].durationSeconds).toBe(7 * 60);
  });

  it("clamps an absurd override instead of accepting it", () => {
    const plan = buildSectionPlan({
      sections: ["ENGLISH"],
      durationOverrides: { ENGLISH: 99 * 60 * 60 },
    });
    expect(plan[0].durationSeconds).toBe(MAX_SECTION_SECONDS);
  });
});

describe("parseSectionPlan", () => {
  it("round-trips a plan through JSON", () => {
    expect(parseSectionPlan(JSON.parse(JSON.stringify(fullPlan)))).toEqual(fullPlan);
  });

  it("returns nothing for a malformed blob rather than substituting defaults", () => {
    // A silently-substituted plan would hand a candidate a different
    // battery than the one issued to them — the exact failure snapshotting
    // exists to prevent. Better for the caller to see there is no plan.
    expect(parseSectionPlan(null)).toEqual([]);
    expect(parseSectionPlan("ENGLISH")).toEqual([]);
    expect(parseSectionPlan({ section: "ENGLISH" })).toEqual([]);
    expect(parseSectionPlan([{ section: "NOPE", itemCount: 1, durationSeconds: 60 }])).toEqual([]);
    expect(parseSectionPlan([{ section: "ENGLISH", itemCount: "lots", durationSeconds: 60 }])).toEqual(
      []
    );
  });

  it("re-reads `scored` from the section definition, not from the stored row", () => {
    // Whether personality counts toward a score is a product rule, not
    // something a persisted blob gets a vote on. A tampered or stale
    // snapshot claiming otherwise must not win.
    const parsed = parseSectionPlan([
      { section: "PERSONALITY", itemCount: 30, durationSeconds: 480, scored: true },
    ]);
    expect(parsed[0].scored).toBe(false);
  });

  it("drops a duplicated section", () => {
    const parsed = parseSectionPlan([
      { section: "ENGLISH", itemCount: 12, durationSeconds: 600 },
      { section: "ENGLISH", itemCount: 12, durationSeconds: 600 },
    ]);
    expect(parsed.length).toBe(1);
  });
});

// --- The per-section clock ------------------------------------------------

describe("sectionAllowances — accommodation time", () => {
  it("leaves the plan alone with no accommodation", () => {
    expect(sectionAllowances(fullPlan, 0)).toEqual(fullPlan.map((e) => e.durationSeconds));
    expect(sectionAllowances(fullPlan, null)).toEqual(fullPlan.map((e) => e.durationSeconds));
  });

  it("spreads extra time across every section, not onto the last one", () => {
    // "+50% time" is what an accommodation grants. Adding the whole
    // allowance to the final section would give a candidate with a
    // documented need no extra time at all on the first three, which is not
    // the adjustment anyone agreed to.
    const base = planTotalSeconds(fullPlan);
    const allowances = sectionAllowances(fullPlan, base); // 100% extra

    for (let i = 0; i < fullPlan.length; i++) {
      expect(allowances[i], fullPlan[i].section).toBeGreaterThan(fullPlan[i].durationSeconds);
    }
  });

  it("sums to exactly what the candidate was promised", () => {
    // Otherwise the invite email states one total and the clocks add up to
    // another. The last section absorbs the rounding remainder.
    const base = planTotalSeconds(fullPlan);
    for (const extra of [60, 301, 599, 907, base]) {
      const total = sectionAllowances(fullPlan, extra).reduce((sum, n) => sum + n, 0);
      expect(total, `extra=${extra}`).toBe(base + extra);
    }
  });

  it("handles an empty plan without dividing by zero", () => {
    expect(sectionAllowances([], 600)).toEqual([]);
  });
});

describe("a section deadline can outrun the battery backstop", () => {
  it("stamps a section deadline past attemptEndsAt when the candidate idles", () => {
    // Documents WHY advanceSection and saveAnswer check hasTimedOut
    // themselves rather than trusting the section clock. sectionDeadlineFor
    // is relative to when the section is ENTERED and knows nothing about
    // the battery, so a candidate who sits on the interstitial past the
    // backstop gets a fresh, fully valid section clock that runs well past
    // it — and the backstop stops being one. The timer module is right to
    // allow this (it computes one clock, not policy); the callers are what
    // must refuse.
    const started = new Date("2026-12-01T09:00:00Z");
    const batteryEnd = batteryDeadlineFor(fullPlan, 0, started);

    // They finish section 0, then wander off for three hours.
    const entersLate = new Date(batteryEnd.getTime() + 60 * 60 * 1000);
    const sectionEnd = sectionDeadlineFor(fullPlan, 1, 0, entersLate);

    expect(sectionEnd.getTime()).toBeGreaterThan(batteryEnd.getTime());
  });
});

describe("totalAllowedSecondsForDisplay — pre-battery rows", () => {
  it("sums the plan when there is one", () => {
    const base = planTotalSeconds(fullPlan);
    expect(totalAllowedSecondsForDisplay(fullPlan, 1, 0)).toBe(base);
    // The plan wins over durationSeconds, which is the ROLE allowance alone.
    expect(totalAllowedSecondsForDisplay(fullPlan, 999, 600)).toBe(base + 600);
  });

  it("falls back to durationSeconds for an assessment issued before the battery", () => {
    // Every row predating this feature has sectionsJson null, so the plan
    // parses to []. Summing that renders a finished 30-minute test as
    // "0 min" in the recruiter's list — and told the candidate their test
    // was 0 minutes long in the reminder email. Found in a browser.
    expect(totalAllowedSecondsForDisplay([], 30 * 60, 0)).toBe(30 * 60);
    expect(totalAllowedSecondsForDisplay([], 30 * 60, 600)).toBe(30 * 60 + 600);
  });

  it("reports zero only when there is genuinely nothing to report", () => {
    expect(totalAllowedSecondsForDisplay([], 0, 600)).toBe(0);
    expect(totalAllowedSecondsForDisplay([], null, 600)).toBe(0);
  });
});

describe("the section clock gates answering", () => {
  const start = new Date("2026-12-01T10:00:00Z");
  const plan = buildSectionPlan({ sections: ["ENGLISH", "ROLE"], roleItemCount: 10 });

  it("stamps a deadline from when the section is ENTERED, not from the battery start", () => {
    // A candidate who spends two minutes reading the intro card for section
    // two must not be charged for it.
    const entered = new Date(start.getTime() + 20 * 60 * 1000);
    const deadline = sectionDeadlineFor(plan, 1, 0, entered);
    expect(deadline.getTime() - entered.getTime()).toBe(plan[1].durationSeconds * 1000);
  });

  it("serves questions while the section runs and stops the moment it does not", () => {
    const sectionEndsAt = new Date(start.getTime() + 600_000);
    const clock = { plan, sectionIndex: 0, sectionEndsAt };

    expect(isSectionOpen(clock, new Date(sectionEndsAt.getTime() - 1))).toBe(true);
    expect(isSectionOpen(clock, sectionEndsAt)).toBe(false);
    // No grace at all on serving — handing out a question after the
    // deadline would make the save grace an extension of the test.
    expect(isSectionOpen(clock, new Date(sectionEndsAt.getTime() + 1))).toBe(false);
  });

  it("accepts an answer inside the grace window but not beyond it", () => {
    const sectionEndsAt = new Date(start.getTime() + 600_000);
    const clock = { plan, sectionIndex: 0, sectionEndsAt };

    expect(canAcceptSectionAnswer(clock, new Date(sectionEndsAt.getTime() + 5_000))).toBe(true);
    expect(canAcceptSectionAnswer(clock, new Date(sectionEndsAt.getTime() + 11_000))).toBe(true);
    expect(canAcceptSectionAnswer(clock, new Date(sectionEndsAt.getTime() + 13_000))).toBe(false);
  });

  it("refuses everything for a section that has not been entered", () => {
    const clock = { plan, sectionIndex: 1, sectionEndsAt: null };
    expect(isSectionOpen(clock, start)).toBe(false);
    expect(canAcceptSectionAnswer(clock, start)).toBe(false);
    expect(sectionTimedOut(clock, start)).toBe(false);
  });

  it("reports the remaining time in the section, floored at zero", () => {
    const sectionEndsAt = new Date(start.getTime() + 90_000);
    const clock = { plan, sectionIndex: 0, sectionEndsAt };
    expect(sectionRemainingSeconds(clock, start)).toBe(90);
    expect(sectionRemainingSeconds(clock, new Date(sectionEndsAt.getTime() + 60_000))).toBe(0);
  });
});

describe("resolveCurrentSection", () => {
  const now = new Date("2026-12-01T11:00:00Z");
  const plan = buildSectionPlan({ sections: ["ENGLISH", "QUANTITATIVE", "ROLE"], roleItemCount: 10 });

  it("stays put while the current section is live", () => {
    const clock = { plan, sectionIndex: 0, sectionEndsAt: new Date(now.getTime() + 60_000) };
    expect(resolveCurrentSection(clock, now)).toBe(0);
  });

  it("advances past a section whose clock expired", () => {
    // This is what stops a stalled section stranding an attempt: close the
    // laptop during the English section, come back an hour later, and you
    // resume at the quantitative section with its full clock rather than
    // finding the whole battery dead.
    const clock = { plan, sectionIndex: 0, sectionEndsAt: new Date(now.getTime() - 60_000) };
    expect(resolveCurrentSection(clock, now)).toBe(1);
  });

  it("returns null once the last section has expired", () => {
    const clock = { plan, sectionIndex: 2, sectionEndsAt: new Date(now.getTime() - 1) };
    expect(resolveCurrentSection(clock, now)).toBeNull();
  });

  it("knows which section is the last one", () => {
    expect(isLastSection({ plan, sectionIndex: 2, sectionEndsAt: null })).toBe(true);
    expect(isLastSection({ plan, sectionIndex: 1, sectionEndsAt: null })).toBe(false);
  });
});

describe("the whole-battery backstop", () => {
  const start = new Date("2026-12-01T09:00:00Z");

  it("is looser than the sum of the section clocks", () => {
    // It exists to stop an abandoned attempt sitting open forever, not to
    // police the gaps between sections. Somebody who stands up for five
    // minutes between sections is behaving normally, and burning them for
    // it would make the backstop a second, hidden deadline.
    const deadline = batteryDeadlineFor(fullPlan, 0, start);
    const sectionSum = planTotalSeconds(fullPlan) * 1000;
    expect(deadline.getTime() - start.getTime()).toBe(sectionSum + BATTERY_SLACK_SECONDS * 1000);
    expect(BATTERY_SLACK_SECONDS).toBeGreaterThanOrEqual(10 * 60);
  });

  it("includes the accommodation", () => {
    const plain = batteryDeadlineFor(fullPlan, 0, start).getTime();
    const adjusted = batteryDeadlineFor(fullPlan, 600, start).getTime();
    expect(adjusted - plain).toBe(600_000);
  });
});
