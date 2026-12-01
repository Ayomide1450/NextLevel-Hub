// The quantitative reasoning bank.
//
// 21 items, 12 drawn per paper. See assessment-bank.ts for the selection
// rule and for why this is curated content rather than AI output.
//
// --- What this section is testing ---
//
// Whether someone can work with the numbers an ordinary job involves:
// percentages, rates, ratios, and reading a figure out of a table correctly.
// That is the actual numeracy demand of nearly every role this product
// serves, including the non-technical ones.
//
// It is NOT a mathematics test. There is no algebra, no geometry, no
// formulae to recall. Four rules every item here follows:
//
//   1. **Arithmetic stays tractable in the head or on paper.** The timing is
//      78 seconds an item, and no calculator is provided — so every answer
//      works out to a round-ish number. An item whose correct answer is
//      443.75 is testing long division under time pressure, which is not
//      the skill in question.
//   2. **Distractors are the results of PLAUSIBLE MISTAKES, not noise.** On
//      a percentage-change item, one option is the change computed against
//      the wrong base; on a "+25% then -20%" item, one option is the answer
//      you get by adding the percentages. A candidate who guesses gets 25%;
//      a candidate who reasons slightly wrong should land on a distractor,
//      because that is what makes the item informative.
//   3. **Data-interpretation items carry their own table.** Items are
//      shuffled within a category when a paper is drawn, so a shared table
//      would be separated from half its questions.
//   4. **No cultural or currency-specific knowledge.** Amounts are generic
//      and no item depends on knowing a tax rule, a local unit, or a
//      regional convention.

import type { Bank } from "@/lib/assessment-bank";

export const QUANTITATIVE_BLUEPRINT = {
  PERCENTAGES: 4,
  DATA_INTERPRETATION: 4,
  WORD_PROBLEMS: 4,
} as const;

export const QUANTITATIVE_BANK: Bank = {
  version: "qa-1",
  blueprint: QUANTITATIVE_BLUEPRINT,
  items: [
    // --- Percentages, ratios and rates (7 in pool, 4 drawn) -------------
    {
      id: "QA-PC-001",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "sequential percentage change",
      prompt:
        "A product costs $80. Its price is increased by 25%, and the new price is later reduced by 20%. What is the final price?",
      options: [
        "$80",
        "$84",
        "$76",
        "$100",
      ],
      // 80 x 1.25 = 100; 100 x 0.8 = 80. The trap is treating +25% and -20%
      // as cancelling to +5% ($84) or as applying to the original ($76).
      correctOptions: [0],
    },
    {
      id: "QA-PC-002",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "percentage increase",
      prompt:
        "Revenue grew from $45,000 to $58,500. What was the percentage increase?",
      options: ["30%", "23%", "13.5%", "77%"],
      // 13,500 / 45,000 = 30%. 23% is the change computed against the new
      // figure instead of the old one.
      correctOptions: [0],
    },
    {
      id: "QA-PC-003",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "working back from a discounted figure",
      prompt:
        "After a 25% discount, an item costs $240. What was the price before the discount?",
      options: ["$320", "$300", "$265", "$288"],
      // 240 / 0.75 = 320. $300 is 240 x 1.25 — adding the percentage back
      // onto the discounted price, which is the standard mistake here.
      correctOptions: [0],
    },
    {
      id: "QA-PC-004",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "ratios",
      prompt:
        "A budget of $240,000 is split between two departments in the ratio 3:5. How much does the smaller share receive?",
      options: ["$90,000", "$80,000", "$96,000", "$144,000"],
      // 3/8 x 240,000 = 90,000. $80,000 comes from dividing by 3 parts
      // instead of 8; $144,000 is the larger share.
      correctOptions: [0],
    },
    {
      id: "QA-PC-005",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "proportions as percentages",
      prompt:
        "Of 250 units produced, 20 were rejected at inspection. What percentage passed?",
      options: ["92%", "8%", "80%", "88%"],
      // 230/250 = 92%. 8% is the rejection rate — the question asked for the
      // other one.
      correctOptions: [0],
    },
    {
      id: "QA-PC-006",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "inverse proportion",
      prompt:
        "Six people complete a task in 10 days. Assuming everyone works at the same rate, how long would four people take?",
      options: ["15 days", "12 days", "6.7 days", "20 days"],
      // 60 person-days / 4 = 15. 6.7 is the answer you get by scaling the
      // wrong way.
      correctOptions: [0],
    },
    {
      id: "QA-PC-007",
      type: "MCQ_SINGLE",
      category: "PERCENTAGES",
      skill: "percentage of a quantity",
      prompt: "A team met 85% of a 320-ticket target. How many tickets is that?",
      options: ["272", "280", "264", "48"],
      correctOptions: [0],
    },

    // --- Data interpretation (7 in pool, 4 drawn) -----------------------
    //
    // Each item restates its own table. The tables are small on purpose: a
    // twelve-row table at 78 seconds an item tests how fast somebody scans,
    // not whether they can read data.
    {
      id: "QA-DI-001",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "reading a table",
      passage:
        "Support tickets received, by month:\n\nJanuary — 420\nFebruary — 385\nMarch — 460\nApril — 510",
      prompt: "Which month saw the largest increase over the month before it?",
      options: ["March", "April", "February", "January"],
      // March +75, April +50. April has the highest total, which is the
      // trap — the question asks about the change, not the level.
      correctOptions: [0],
    },
    {
      id: "QA-DI-002",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "comparing rates from a table",
      passage:
        "Website traffic and signups, by channel:\n\nEmail — 4,000 visitors, 320 signups\nSocial — 10,000 visitors, 400 signups\nSearch — 6,000 visitors, 660 signups\nAds — 5,000 visitors, 250 signups",
      prompt: "Which channel converts visitors to signups at the highest rate?",
      options: ["Search", "Social", "Email", "Ads"],
      // Search 11%, Email 8%, Ads 5%, Social 4%. Social has the most
      // visitors and the second-most signups, which is the trap.
      correctOptions: [0],
    },
    {
      id: "QA-DI-003",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "comparing rates from a table",
      passage:
        "Website traffic and signups, by channel:\n\nEmail — 4,000 visitors, 320 signups\nSocial — 10,000 visitors, 400 signups\nSearch — 6,000 visitors, 660 signups\nAds — 5,000 visitors, 250 signups",
      prompt:
        "Email's conversion rate compared with Social's is best described as:",
      options: [
        "twice as high",
        "slightly higher",
        "slightly lower",
        "four times as high",
      ],
      // Email 8%, Social 4%.
      correctOptions: [0],
    },
    {
      id: "QA-DI-004",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "percentage change within a table",
      passage:
        "Units sold by region:\n\nNorth — Q1: 120, Q2: 168\nSouth — Q1: 200, Q2: 180\nEast — Q1: 90, Q2: 135\nWest — Q1: 160, Q2: 160",
      prompt: "Which region grew the most in percentage terms between Q1 and Q2?",
      options: ["East", "North", "South", "West"],
      // East +50% (90 -> 135, i.e. +45 units); North +40% (120 -> 168, i.e.
      // +48 units). Deliberately rigged so North has the larger gain in
      // UNITS while East has the larger gain in PERCENT — the question asks
      // for percent, and the whole item is that distinction. West is flat
      // and South declined.
      correctOptions: [0],
    },
    {
      id: "QA-DI-005",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "summing from a table",
      passage:
        "Units sold by region:\n\nNorth — Q1: 120, Q2: 168\nSouth — Q1: 200, Q2: 180\nEast — Q1: 90, Q2: 135\nWest — Q1: 160, Q2: 160",
      prompt: "What were total units sold in Q2 across all four regions?",
      options: ["643", "570", "625", "663"],
      // 168+180+135+160 = 643. 570 is the Q1 total — the trap is summing
      // the wrong column.
      correctOptions: [0],
    },
    {
      id: "QA-DI-006",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "reading a table against a condition",
      passage:
        "Average response time by team, against a 4-hour target:\n\nTeam A — 3.2 hours\nTeam B — 4.8 hours\nTeam C — 2.9 hours\nTeam D — 4.1 hours",
      prompt: "How many teams met the 4-hour target?",
      options: ["Two", "Three", "One", "Four"],
      // A and C. D at 4.1 misses it, which is the item.
      correctOptions: [0],
    },
    {
      id: "QA-DI-007",
      type: "MCQ_SINGLE",
      category: "DATA_INTERPRETATION",
      skill: "proportion of a total",
      passage:
        "Monthly spend by category:\n\nSalaries — $84,000\nSoftware — $12,000\nOffice — $18,000\nMarketing — $6,000",
      prompt: "Software accounts for approximately what share of total spend?",
      options: ["10%", "14%", "12%", "17%"],
      // Total 120,000; 12,000/120,000 = exactly 10%.
      correctOptions: [0],
    },

    // --- Word problems (7 in pool, 4 drawn) -----------------------------
    {
      id: "QA-WP-001",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "rates and time",
      prompt:
        "A delivery van travels 180 km at an average speed of 60 km/h. How long does the journey take?",
      options: ["3 hours", "2.5 hours", "3.5 hours", "4 hours"],
      correctOptions: [0],
    },
    {
      id: "QA-WP-002",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "multi-step arithmetic",
      prompt:
        "An invoice lists three items at $45 each and two items at $30 each. A 10% service charge is added to the total. What is the final amount?",
      options: ["$214.50", "$195.00", "$204.50", "$234.00"],
      // 135 + 60 = 195; x 1.1 = 214.50. $195 is the pre-charge subtotal.
      correctOptions: [0],
    },
    {
      id: "QA-WP-003",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "capacity planning",
      prompt:
        "A support team needs to handle 240 tickets a day. Each agent handles 30 tickets a day. How many agents are needed?",
      options: ["8", "7", "9", "12"],
      correctOptions: [0],
    },
    {
      id: "QA-WP-004",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "budget remaining",
      prompt:
        "A project has a budget of $12,000, of which 65% has been spent. How much remains?",
      options: ["$4,200", "$7,800", "$4,800", "$3,600"],
      // 35% of 12,000 = 4,200. $7,800 is the amount spent.
      correctOptions: [0],
    },
    {
      id: "QA-WP-005",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "combined work rates",
      prompt:
        "One person can complete a task in 6 hours and another can complete the same task in 3 hours. Working together at those rates, how long does it take?",
      options: ["2 hours", "4.5 hours", "3 hours", "1.5 hours"],
      // 1/6 + 1/3 = 1/2 per hour. 4.5 is the average of the two times,
      // which is the mistake this item is built around.
      correctOptions: [0],
    },
    {
      id: "QA-WP-006",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "comparing two options",
      prompt:
        "A subscription costs $15 a month, or $144 for a year paid upfront. How much does the annual option save over twelve monthly payments?",
      options: ["$36", "$24", "$18", "$48"],
      // 180 - 144 = 36.
      correctOptions: [0],
    },
    {
      id: "QA-WP-007",
      type: "MCQ_SINGLE",
      category: "WORD_PROBLEMS",
      skill: "unit conversion and totals",
      prompt:
        "A meeting lasts 45 minutes and eight people attend. How much total staff time does it consume?",
      options: ["6 hours", "45 minutes", "4.5 hours", "8 hours"],
      // 8 x 0.75 = 6 person-hours. "45 minutes" is the elapsed time, which
      // is the distinction the item is testing.
      correctOptions: [0],
    },
  ],
};
