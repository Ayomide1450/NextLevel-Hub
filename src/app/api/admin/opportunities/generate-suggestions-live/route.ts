import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateJson, isAiConfigured } from "@/lib/ai";
import { tavilySearch, isTavilyConfigured } from "@/lib/tavily";
import { logError } from "@/lib/error-log";

const CATEGORIES = [
  "SCHOLARSHIP", "REMOTE_JOB", "JOB", "INTERNSHIP", "GRANT", "FELLOWSHIP", "COMPETITION", "CONFERENCE",
  "FREE_TRAINING", "PAID_TRAINING", "UNITED_NATIONS", "LEADERSHIP_PROGRAM",
];

const SYSTEM_PROMPT = `You extract candidate opportunity listings from real search results for a human reviewer
to verify before anything goes live. Base every field ONLY on what's actually in the search results provided —
never fill gaps with your own general knowledge, and never invent a deadline, funding amount, or fact not present
in the source text. If a result doesn't contain enough real information to form a listing, skip it rather than guessing.

AUDIENCE: This platform serves a global audience but is anchored in Nigeria first. Unless the search query
clearly asked for something else, favor results that are genuinely open to Nigerian applicants — Nigeria-specific
programs, or global programs whose eligibility explicitly includes Nigeria or "all countries." If a result's
eligibility clearly excludes Nigeria (e.g. "EU citizens only") and the query didn't specifically ask for that
region, skip it rather than including it.

FRESHNESS — this matters a lot: if the search result text indicates the opportunity is closed, expired, from a
past year's cycle that has since ended, or otherwise no longer accepting applications, SKIP that item entirely —
do not include it just because it was well-written. Only include items that appear to be currently open or
recurring with no indication the current cycle has closed.

This platform is meant to BE the destination someone needs — not a page that just redirects them to yet another
directory/aggregator site. Write the description in your own words, in full: what this opportunity IS, its
purpose, and why it matters — don't just restate a one-line teaser from the source.

IMPORTANT — identify the source type: if the URL/content is from a secondary aggregator or listing site
(e.g. scholarships.com, a "top 10 scholarships" blog post, a general jobs board repost) rather than the
organization's own official page, set "sourceIsAggregator": true. This tells the reviewer they still need to
find and link the organization's actual official page — the platform should point users to the real, authoritative
source, not to another middleman.

EVERY FIELD BELOW IS MANDATORY when the source actually contains that information — eligibility, howToApply,
documentsNeeded, and benefits should all be filled in with real specifics from the source, not left thin. Only
leave a field genuinely blank if the source truly doesn't cover it at all — don't pad with vague filler either way.

Return ONLY a JSON object of this shape:
{ "items": [ {
  "title": string, "organization": string,
  "description": string (3-5 sentences: what this is, its purpose, why it matters),
  "eligibility": string (who can apply, based only on what the source actually states),
  "howToApply": string (the actual process, based only on the source),
  "documentsNeeded": string (only if the source actually mentions specific documents — "- " bullets),
  "benefits": string (only if the source actually states what's included),
  "category": one of ${CATEGORIES.join("|")}, "country": string or null, "remote": boolean, "funding": string or null,
  "sourceUrl": string (the exact URL this came from), "sourceIsAggregator": boolean
}, ... ] }
Only include items with genuine substance — an empty array is fine if nothing in the results is usable.
Leave any field blank/null rather than guessing if the source doesn't actually cover it.`;

// POST /api/admin/opportunities/generate-suggestions-live — { query } (STAFF+)
// Unlike /generate-suggestions (AI's own knowledge only), this actually
// searches the web via Tavily first, then has the AI extract structured
// data ONLY from those real results — grounded in genuine current pages,
// not the model's training data. Same mandatory-review safety as the
// knowledge-only version: every draft still lands as AI_DRAFT, and approval
// is still blocked until the placeholder apply URL is manually replaced —
// a real source URL being found doesn't bypass that, since the found URL
// could still be the wrong page or a stale listing.
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin("STAFF");
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  if (!isAiConfigured()) return NextResponse.json({ error: "GROQ_API_KEY is not set." }, { status: 503 });
  if (!isTavilyConfigured()) return NextResponse.json({ error: "TAVILY_API_KEY is not set." }, { status: 503 });

  const { query } = await request.json();
  if (!query || typeof query !== "string" || query.trim().length < 3) {
    return NextResponse.json({ error: "Enter something to search for, e.g. 'remote UX internships 2026'." }, { status: 400 });
  }

  // Bias toward the current application cycle rather than whatever ranks
  // highest overall (often an older, more-linked-to post from a past year) —
  // scholarship/job cycles are typically referenced by year, so appending
  // the current and next year surfaces this cycle's actual page instead of
  // a stale one that happens to have more backlinks. Skipped if the admin's
  // own query already names a year, so it doesn't double up oddly.
  const currentYear = new Date().getFullYear();
  const queryHasYear = /\b20\d{2}\b/.test(query);
  const searchQuery = queryHasYear ? query : `${query} ${currentYear} ${currentYear + 1}`;

  let searchResults;
  try {
    searchResults = await tavilySearch(searchQuery, 6);
  } catch (err) {
    console.error("Tavily search error:", err);
    logError("api/admin/opportunities/generate-suggestions-live", err);
    return NextResponse.json({ error: "Web search failed. Please try again." }, { status: 502 });
  }

  if (searchResults.length === 0) {
    return NextResponse.json({ error: "No search results found for that query." }, { status: 404 });
  }

  const searchContext = searchResults
    .map((r, i) => `[Result ${i + 1}] ${r.title}\nURL: ${r.url}\n${r.content.slice(0, 800)}`)
    .join("\n\n");

  type Draft = {
    title: string; organization: string; description: string;
    eligibility: string; howToApply: string; documentsNeeded: string; benefits: string;
    category: string; country: string | null; remote: boolean; funding: string | null;
    sourceUrl: string; sourceIsAggregator: boolean;
  };

  let drafts: Draft[];
  try {
    // Same reasoning as generate-suggestions: the model needs to be told
    // today's actual date to correctly judge whether a search result
    // describes a still-open cycle or a past one, rather than falling back
    // on its own (training-cutoff-biased) sense of "now."
    const today = new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
    const result = await generateJson<{ items: Draft[] }>([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Today's real date is ${today}. Search query was: "${query}"\n\nSearch results:\n\n${searchContext}` },
    ]);
    drafts = Array.isArray(result?.items) ? result.items : [];
  } catch (err) {
    console.error("Live-search extraction error:", err);
    logError("api/admin/opportunities/generate-suggestions-live", err);
    return NextResponse.json({ error: "AI extraction failed. Please try again." }, { status: 502 });
  }

  if (drafts.length === 0) {
    return NextResponse.json({ error: "The AI couldn't find usable listings in these search results." }, { status: 404 });
  }

  const placeholderDeadline = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  const created = await prisma.$transaction(
    drafts.map((d) => {
      const aggregatorWarning = d.sourceIsAggregator
        ? `⚠ SOURCE IS A SECONDARY AGGREGATOR, NOT THE OFFICIAL PAGE — find and link the organization's own official page before publishing.\n\n`
        : "";
      return prisma.opportunity.create({
        data: {
          title: d.title,
          organization: d.organization,
          // Source URL appended so the reviewer can click through and verify
          // before copying the real apply link into the (still blocked) field below.
          description: `${aggregatorWarning}${d.description}\n\n- Source: ${d.sourceUrl}`,
          eligibility: d.eligibility || null,
          howToApply: d.howToApply || null,
          documentsNeeded: d.documentsNeeded || null,
          benefits: d.benefits || null,
          category: CATEGORIES.includes(d.category) ? (d.category as never) : "REMOTE_JOB",
          country: d.country,
          remote: Boolean(d.remote),
          funding: d.funding,
          deadline: placeholderDeadline,
          applyUrl: "https://REPLACE-ME-verify-this-url.example.com",
          status: "AI_DRAFT",
        },
      });
    })
  );

  return NextResponse.json({ created: created.length });
}
