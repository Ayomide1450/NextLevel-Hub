import type { Opportunity } from "@prisma/client";
import { stripMarkdownForPreview } from "@/lib/simple-markdown";

const APP_URL = process.env.NEXTAUTH_URL || "https://www.nextlevelhub.xyz";

const JOB_LIKE_CATEGORIES = new Set(["JOB", "REMOTE_JOB", "INTERNSHIP"]);

// Google's baseSalary.value.unitText only recognizes these four — our
// "PROJECT" period has no equivalent, so a listing paid per-project simply
// gets no baseSalary block rather than an invalid/misleading one.
const SCHEMA_SALARY_UNIT: Record<string, string> = { YEAR: "YEAR", MONTH: "MONTH", HOUR: "HOUR" };

/**
 * Google's Job Posting rich result (and general LLM/agent consumption) needs
 * schema.org JSON-LD, not just OpenGraph tags — OG only helps social-link
 * previews, it's invisible to search/AI crawlers looking for structured
 * data. JobPosting is the schema Google actually recognizes; everything else
 * (scholarships, grants, fellowships — schema.org has no dedicated type for
 * these) gets a plain Article so the page is still described.
 */
export function buildOpportunityJsonLd(opportunity: Opportunity): object {
  const url = `${APP_URL}/opportunities/${opportunity.id}`;
  const description = stripMarkdownForPreview(opportunity.description);

  if (JOB_LIKE_CATEGORIES.has(opportunity.category)) {
    const salaryUnit = opportunity.salaryPeriod ? SCHEMA_SALARY_UNIT[opportunity.salaryPeriod] : undefined;
    const hasSalary = (opportunity.salaryMin != null || opportunity.salaryMax != null) && salaryUnit;

    return {
      "@context": "https://schema.org",
      "@type": "JobPosting",
      title: opportunity.title,
      description,
      datePosted: opportunity.createdAt.toISOString(),
      ...(opportunity.deadline ? { validThrough: opportunity.deadline.toISOString() } : {}),
      hiringOrganization: { "@type": "Organization", name: opportunity.organization },
      employmentType: opportunity.category === "INTERNSHIP" ? "INTERN" : "FULL_TIME",
      ...(opportunity.remote
        ? {
            jobLocationType: "TELECOMMUTE",
            // For a remote posting, schema.org's applicantLocationRequirements
            // means "which countries may apply from" — that's eligibleCountries,
            // not destinationCountry (which is where the org itself is based
            // and isn't meaningful for a remote role).
            applicantLocationRequirements:
              opportunity.eligibleCountries.length > 0
                ? opportunity.eligibleCountries.map((c) => ({ "@type": "Country", name: c }))
                : { "@type": "Country", name: "Any" },
          }
        : { jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: opportunity.destinationCountry || undefined } } }),
      ...(hasSalary
        ? {
            baseSalary: {
              "@type": "MonetaryAmount",
              currency: opportunity.salaryCurrency || "USD",
              value: {
                "@type": "QuantitativeValue",
                minValue: opportunity.salaryMin ?? opportunity.salaryMax,
                maxValue: opportunity.salaryMax ?? opportunity.salaryMin,
                unitText: salaryUnit,
              },
            },
          }
        : {}),
      url,
    };
  }

  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: opportunity.title,
    description,
    datePublished: opportunity.createdAt.toISOString(),
    author: { "@type": "Organization", name: opportunity.organization },
    url,
  };
}

/**
 * Homepage identity structured data — Organization nested inside WebSite,
 * the combination Google/LLM crawlers use to resolve "who runs this site"
 * and "what is it" programmatically instead of inferring it from prose.
 * `sameAs` (official social profiles) is deliberately omitted: this app has
 * no confirmed, live social accounts anywhere in the codebase, and listing
 * a guessed or dead profile would actively hurt brand-entity resolution
 * rather than help it. Add real profile URLs here once they exist.
 */
export function buildOrganizationJsonLd(): object {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "NextLevel Hub",
    url: APP_URL,
    description:
      "Discover, prepare for, and win the scholarship, job, grant or fellowship that moves you forward.",
    publisher: {
      "@type": "Organization",
      name: "NextLevel Hub",
      url: APP_URL,
    },
  };
}
