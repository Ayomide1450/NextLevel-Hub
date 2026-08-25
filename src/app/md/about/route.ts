import { markdownResponse } from "@/lib/markdown-response";

// Markdown representation of /about — static, mirrors src/app/about/page.tsx's
// copy verbatim so the two never drift silently out of sync (see that file
// if this content ever needs to change).
export async function GET() {
  const lines = [
    "# Built for people going somewhere.",
    "",
    "Opportunities are scattered across hundreds of websites, and even after finding one, most people struggle to prepare a competitive application. NextLevel Hub exists to close that gap — combining opportunity discovery with the AI tools it actually takes to win.",
    "",
    "We're building for students, graduates, professionals, and researchers — anyone whose next step depends on finding, and winning, the right opportunity.",
    "",
    "## Key pages",
    "",
    "- [Home](/)",
    "- [Browse opportunities](/opportunities)",
    "- [Sitemap](/sitemap.xml)",
  ];
  return markdownResponse(lines.join("\n") + "\n");
}
