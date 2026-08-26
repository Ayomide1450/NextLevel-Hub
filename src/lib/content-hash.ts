import { createHash } from "node:crypto";

/**
 * sha256 hex digest — the cheap, exact "has this page's content actually
 * changed since we last saw it" signal used by the opportunity crawler
 * pipeline (RawCrawlResult.contentHash, Opportunity.sourceContentHash).
 * Comparing hashes avoids re-running the AI extraction step on a source
 * page that hasn't changed at all since the last crawl.
 */
export function hashContent(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
