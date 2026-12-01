// The English & verbal reasoning bank.
//
// 22 items, 12 drawn per paper. See assessment-bank.ts for the selection
// rule and for why this is curated content rather than AI output.
//
// --- What this section is testing, and what it is deliberately not ---
//
// It tests whether someone can read a piece of workplace writing accurately,
// write a correct sentence, and tell what a word means from its context.
// Those are job requirements for most roles this product serves.
//
// It is NOT testing cultural knowledge, idiom, or how native the candidate
// sounds. Three rules follow, and every item here is written to them:
//
//   1. **Every comprehension answer is derivable from the passage alone.**
//      No item can be answered faster by someone who happens to know the
//      subject, and no item can be got wrong by someone who knows the
//      subject better than the passage does. Where a passage makes a claim,
//      the question asks what the passage says, not whether it is true.
//   2. **No idioms, no regional usage, no cultural references.** A candidate
//      in Lagos, Manila or Leeds must have identical odds. This rules out
//      most published verbal-reasoning content, which is thick with British
//      and American idiom.
//   3. **Each comprehension item carries its own passage.** Items are
//      shuffled within a category when a paper is drawn, so a shared passage
//      would get separated from half its questions.
//
// Passages are short on purpose. At 50 seconds per item, a 300-word passage
// is a reading-speed test; 60-90 words asks whether the candidate read
// carefully, which is the thing worth knowing.

import type { Bank } from "@/lib/assessment-bank";

export const ENGLISH_BLUEPRINT = {
  READING_COMPREHENSION: 5,
  USAGE: 4,
  VOCABULARY: 3,
} as const;

export const ENGLISH_BANK: Bank = {
  // Bump on any item change. Recorded on each paper so a report can say
  // which bank a candidate actually sat.
  version: "en-1",
  blueprint: ENGLISH_BLUEPRINT,
  items: [
    // --- Reading comprehension (9 in pool, 5 drawn) ---------------------
    //
    // The distractors are the design work here. Each item has one option
    // that is true in the world but not stated in the passage, and one that
    // is stated but does not answer the question asked. Those are the two
    // mistakes careless reading actually produces; "obviously wrong" options
    // test nothing.
    {
      id: "EN-RC-001",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "reading for detail",
      passage:
        "The support team changed how it handles refund requests. Previously, any refund above $200 needed a manager's approval, which added about two days to the process. Under the new policy, agents can approve refunds up to $500 themselves, but every refund they approve above $200 is reviewed by a manager afterwards. The team reports that the average refund now takes four hours instead of two days.",
      prompt: "According to the passage, what happens now to a refund of $300 approved by an agent?",
      options: [
        "A manager reviews it after the agent has approved it.",
        "A manager must approve it before the agent can issue it.",
        "It is issued with no manager involvement at any point.",
        "It is rejected, because it is above the agent's $200 limit.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-002",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "distinguishing claim from evidence",
      passage:
        "A company surveyed its employees about remote work. Of those who responded, 78% said they were more productive at home. The company has since made remote work permanent, citing the survey. However, only 31% of employees responded to the survey, and the company did not measure output before or after the change.",
      prompt: "Which statement is best supported by the passage?",
      options: [
        "The survey measured what employees believed about their productivity, not their productivity.",
        "Employees were 78% more productive when working from home.",
        "The survey proves remote work increased productivity at this company.",
        "Most employees at the company opposed the move to permanent remote work.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-003",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "reading for detail",
      passage:
        "The warehouse operates two shifts. The early shift runs from 6am to 2pm and handles all incoming deliveries. The late shift runs from 2pm to 10pm and handles outgoing orders, except on Fridays, when outgoing orders are handled by the early shift so that the late shift can complete the weekly stock count.",
      prompt: "Who handles outgoing orders on a Friday?",
      options: [
        "The early shift.",
        "The late shift.",
        "Both shifts share them equally.",
        "Outgoing orders are not processed on Fridays.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-004",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "identifying an unstated assumption",
      passage:
        "A manager argues that the team should stop holding its weekly meeting. She points out that the meeting takes one hour, that eight people attend, and that the team therefore spends eight hours a week on it. That time, she says, would be better spent on project work.",
      prompt: "The manager's argument depends on which assumption?",
      options: [
        "The meeting does not produce value that would be lost if it stopped.",
        "The team has more project work than it can currently complete.",
        "Eight people is too many for a useful meeting.",
        "The meeting could be shortened to thirty minutes instead.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-005",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "reading for tone and intent",
      passage:
        "Thank you for sending the draft through. I can see the amount of work that has gone into it, and the structure in the second half is much clearer than the last version. Before it goes to the client, though, the figures in section 3 need checking against the source data — two of them do not match what I have, and the client will almost certainly notice.",
      prompt: "What is the writer's main purpose?",
      options: [
        "To request a specific correction before the document is sent on.",
        "To reject the draft and ask for it to be rewritten.",
        "To praise the improvement in the second half of the draft.",
        "To warn that the client is likely to be dissatisfied with the work.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-006",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "reading a conditional rule",
      passage:
        "Expenses are reimbursed within 30 days of submission, provided a receipt is attached. Claims without a receipt are held and the employee is notified; if a receipt is supplied within 60 days of the original submission, the claim proceeds normally. Claims still without a receipt after 60 days are closed and cannot be reopened.",
      prompt:
        "An employee submits a claim with no receipt and supplies one 40 days later. What happens to the claim?",
      options: [
        "It proceeds normally.",
        "It is closed and cannot be reopened.",
        "It is reimbursed immediately, since 40 days is within the 30-day window.",
        "It is held indefinitely until a manager intervenes.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-007",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "distinguishing claim from evidence",
      passage:
        "Two teams released a feature in the same month. Team A's feature was used by 12,000 people in its first week; Team B's by 3,000. Team A's feature was promoted on the site's home page for that week. Team B's was announced only in the monthly newsletter.",
      prompt: "Which conclusion does the passage support?",
      options: [
        "The difference in usage cannot be attributed to the features themselves on this evidence.",
        "Team A's feature is four times more useful than Team B's.",
        "Promoting a feature on the home page multiplies its usage by four.",
        "Team B should have used the home page instead of the newsletter.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-008",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "reading for detail",
      passage:
        "The library's new system lets members renew a book twice. A third renewal is refused if another member has reserved the title; if nobody has reserved it, a third renewal is granted but the loan period is halved. From the fourth renewal onwards, the book must be returned and borrowed again in person.",
      prompt:
        "A member wants a third renewal on a book nobody has reserved. What does the system do?",
      options: [
        "Grants it, but for half the usual loan period.",
        "Refuses it, because only two renewals are allowed.",
        "Grants it for the usual loan period.",
        "Requires the member to return the book and borrow it again in person.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-RC-009",
      type: "MCQ_SINGLE",
      category: "READING_COMPREHENSION",
      skill: "identifying a logical gap",
      passage:
        "A report notes that employees who attended the optional training course were promoted at twice the rate of those who did not. The report recommends making the course compulsory in order to raise the promotion rate across the company.",
      prompt: "What is the main weakness in the report's recommendation?",
      options: [
        "The employees who chose to attend may already have been more likely to be promoted.",
        "The report does not say how long the training course takes to complete.",
        "Promotion rates are a poor measure of an employee's performance.",
        "Compulsory training is usually less effective than optional training.",
      ],
      correctOptions: [0],
    },

    // --- Usage (7 in pool, 4 drawn) -------------------------------------
    //
    // Restricted to errors that change or obscure MEANING in real workplace
    // writing: agreement, pronoun reference, misplaced modifiers, comma
    // splices. Deliberately excluded: who/whom, split infinitives, ending
    // on a preposition, and every other shibboleth that marks schooling
    // rather than clarity.
    {
      id: "EN-US-001",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "subject-verb agreement",
      prompt: "Which sentence is correct?",
      options: [
        "The list of items that need approval is on your desk.",
        "The list of items that need approval are on your desk.",
        "The list of items that needs approval are on your desk.",
        "The list of items what need approval is on your desk.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-US-002",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "pronoun reference",
      prompt:
        "\"When the client sent the invoice to the supplier, they said it was incorrect.\" Why is this sentence unclear?",
      options: [
        "It is not clear whether \"they\" means the client or the supplier.",
        "\"Invoice\" should be plural to agree with \"they\".",
        "\"Sent\" is the wrong tense for a completed action.",
        "A sentence cannot begin with \"When\".",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-US-003",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "misplaced modifiers",
      prompt: "Which sentence says that the manager — not the report — was delayed?",
      options: [
        "Delayed by traffic, the manager submitted the report late.",
        "The manager submitted the report, delayed by traffic, late.",
        "Delayed by traffic, the report was submitted late by the manager.",
        "The report, delayed by traffic, was submitted late.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-US-004",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "sentence boundaries",
      prompt: "Which version is correctly punctuated?",
      options: [
        "The server was down for an hour; we lost about 200 orders.",
        "The server was down for an hour, we lost about 200 orders.",
        "The server was down for an hour we lost about 200 orders.",
        "The server was down for an hour: and we lost about 200 orders.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-US-005",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "concision",
      prompt:
        "Which rewrite of \"Due to the fact that we did not receive a response from the vendor, we made the decision to cancel\" keeps the meaning and is clearest?",
      options: [
        "Because the vendor did not respond, we cancelled.",
        "Due to no response being received, cancellation was decided upon.",
        "We cancelled, the vendor having failed to make a response to us.",
        "The vendor did not respond. Cancellation.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-US-006",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "conditional and tense consistency",
      prompt: "Which sentence is correct?",
      options: [
        "If we had tested the release, we would have found the bug.",
        "If we would have tested the release, we would have found the bug.",
        "If we tested the release, we would have found the bug.",
        "If we had tested the release, we had found the bug.",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-US-007",
      type: "MCQ_SINGLE",
      category: "USAGE",
      skill: "parallel structure",
      prompt: "Which sentence uses parallel structure correctly?",
      options: [
        "The role involves writing reports, answering queries, and training new staff.",
        "The role involves writing reports, to answer queries, and trains new staff.",
        "The role involves writing reports, answering queries, and to train new staff.",
        "The role involves to write reports, answering queries, and new staff training.",
      ],
      correctOptions: [0],
    },

    // --- Vocabulary in context (6 in pool, 3 drawn) ---------------------
    //
    // Always in context, never a bare definition. "What does 'mitigate'
    // mean?" tests whether someone has met the word; "what does it mean
    // HERE?" tests whether they can read. The words are ones that genuinely
    // appear in workplace writing.
    {
      id: "EN-VO-001",
      type: "MCQ_SINGLE",
      category: "VOCABULARY",
      skill: "vocabulary in context",
      prompt:
        "\"The team took steps to mitigate the risk of a second outage.\" In this sentence, \"mitigate\" most nearly means:",
      options: ["reduce", "eliminate", "investigate", "accept"],
      correctOptions: [0],
    },
    {
      id: "EN-VO-002",
      type: "MCQ_SINGLE",
      category: "VOCABULARY",
      skill: "vocabulary in context",
      prompt:
        "\"Her account of the incident was corroborated by two colleagues.\" In this sentence, \"corroborated\" most nearly means:",
      options: ["confirmed", "questioned", "recorded", "summarised"],
      correctOptions: [0],
    },
    {
      id: "EN-VO-003",
      type: "MCQ_SINGLE",
      category: "VOCABULARY",
      skill: "vocabulary in context",
      prompt:
        "\"The two requirements are not mutually exclusive.\" This means the two requirements:",
      options: [
        "can both be met at the same time",
        "must be met one after the other",
        "cannot both be met",
        "are equally important",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-VO-004",
      type: "MCQ_SINGLE",
      category: "VOCABULARY",
      skill: "vocabulary in context",
      prompt:
        "\"The figures in the two reports are inconsistent.\" This means the figures:",
      options: [
        "do not agree with each other",
        "are both incorrect",
        "change frequently",
        "are difficult to understand",
      ],
      correctOptions: [0],
    },
    {
      id: "EN-VO-005",
      type: "MCQ_SINGLE",
      category: "VOCABULARY",
      skill: "vocabulary in context",
      prompt:
        "\"Approval is contingent on the budget being signed off.\" In this sentence, \"contingent on\" most nearly means:",
      options: ["dependent on", "delayed by", "unrelated to", "requested by"],
      correctOptions: [0],
    },
    {
      id: "EN-VO-006",
      type: "MCQ_SINGLE",
      category: "VOCABULARY",
      skill: "vocabulary in context",
      prompt:
        "\"The manager was candid about the project's problems.\" In this sentence, \"candid\" most nearly means:",
      options: ["honest and direct", "anxious", "unaware", "optimistic"],
      correctOptions: [0],
    },
  ],
};
