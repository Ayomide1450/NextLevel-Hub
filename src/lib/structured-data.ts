import type { Opportunity } from "@prisma/client";
import { stripMarkdownForPreview } from "@/lib/simple-markdown";

const APP_URL = process.env.NEXTAUTH_URL || "https://www.nextlevelhub.xyz";

const JOB_LIKE_CATEGORIES = new Set(["JOB", "REMOTE_JOB", "INTERNSHIP"]);

/**
 * Google's Job Posting rich result (and general LLM/agent consumption) needs
 * schema.org JSON-LD, not just OpenGraph tags — OG only helps social-link
 * previews, it's invisible to search/AI crawlers looking for structured
 * data. JobPosting is the schema Google actually recognizes; everything else
 * (scholarships, grants, fellowships — schema.org has no dedicated type for
 * these) gets a plain Article so the page is still described, just without a
 * rich-result eligibility claim we can't back with real fields (salary, etc).
 */
export function buildOpportunityJsonLd(opportunity: Opportunity): object {
  const url = `${APP_URL}/opportunities/${opportunity.id}`;
  const description = stripMarkdownForPreview(opportunity.description);

  if (JOB_LIKE_CATEGORIES.has(opportunity.category)) {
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
        ? { jobLocationType: "TELECOMMUTE", applicantLocationRequirements: { "@type": "Country", name: opportunity.country || "Any" } }
        : { jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressCountry: opportunity.country || undefined } } }),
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
