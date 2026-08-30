import { prisma } from "@/lib/prisma";
import { categoryLabels } from "@/lib/opportunity-category-labels";
import { formatSalaryRange } from "@/lib/salary";
import { markdownResponse } from "@/lib/markdown-response";

function formatDate(d: Date | null) {
  if (!d) return "No deadline";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// Markdown representation of /opportunities/[id] — reached via src/proxy.ts
// rewriting a matching GET request here. `opportunity.description` is
// already stored in the same lightweight markdown dialect
// src/lib/simple-markdown.ts renders for the HTML page (**bold**, *italic*,
// "- " bullets), so it's passed through as-is rather than re-rendered.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const opportunity = await prisma.opportunity.findUnique({ where: { id } });

  if (!opportunity || opportunity.status !== "PUBLISHED") {
    return markdownResponse(
      [
        "# Opportunity not found",
        "",
        "This opportunity doesn't exist, was removed, or is no longer published.",
        "",
        "- [Browse opportunities](/opportunities)",
        "- [Sitemap](/sitemap.xml)",
      ].join("\n") + "\n",
      404
    );
  }

  const salaryDisplay = formatSalaryRange(opportunity) || opportunity.funding;

  const lines = [
    `# ${opportunity.title}`,
    "",
    `**Organization:** ${opportunity.organization}`,
    `**Category:** ${categoryLabels[opportunity.category as keyof typeof categoryLabels] ?? opportunity.category}`,
    `**Deadline:** ${formatDate(opportunity.deadline)}`,
    `**Location:** ${opportunity.remote ? "Remote" : opportunity.destinationCountry || "Unspecified"}`,
    ...(salaryDisplay ? [`**Compensation:** ${salaryDisplay}`] : []),
    "",
    "## Description",
    "",
    opportunity.description,
    ...(opportunity.eligibility ? ["", "## Eligibility", "", opportunity.eligibility] : []),
    ...(opportunity.eligibleCountries.length > 0 ? ["", "## Eligible countries", "", opportunity.eligibleCountries.join(", ")] : []),
    ...(opportunity.howToApply ? ["", "## How to apply", "", opportunity.howToApply] : []),
    ...(opportunity.applyUrl ? ["", `## Apply`, "", `[Apply on the source site](${opportunity.applyUrl})`] : []),
    "",
    "## Key pages",
    "",
    "- [Browse opportunities](/opportunities)",
    "- [Sitemap](/sitemap.xml)",
  ];

  return markdownResponse(lines.join("\n") + "\n");
}
