import { prisma } from "@/lib/prisma";
import AiSuggestionsClient from "./AiSuggestionsClient";
import BackfillEmbeddingsButton from "./BackfillEmbeddingsButton";
import ProcessCrawlQueueButton from "./ProcessCrawlQueueButton";

export default async function AdminAiSuggestionsPage() {
  const drafts = await prisma.opportunity.findMany({
    where: { status: "AI_DRAFT" },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div>
      <h2 className="font-display text-2xl text-ink font-semibold mb-1">AI-Suggested Opportunities</h2>
      <p className="text-sm text-ink/60 mb-4">
        Drafted from the AI&apos;s general knowledge — not live web search. Every field may be outdated, wrong,
        or invented. Nothing here is ever auto-published.
      </p>

      <BackfillEmbeddingsButton />
      <ProcessCrawlQueueButton />
      <div className="bg-coral/10 border border-coral/30 rounded-xl p-4 text-sm text-ink/70 mb-6">
        <strong>Before approving any draft:</strong> verify the organization is real and currently running this
        program, confirm the actual deadline, and replace the placeholder apply URL with the real application
        link. Approval is blocked until the placeholder URL is replaced.
      </div>

      <AiSuggestionsClient
        drafts={drafts.map((d) => ({
          id: d.id,
          title: d.title,
          organization: d.organization,
          category: d.category,
          applyUrl: d.applyUrl || "",
        }))}
      />
    </div>
  );
}
