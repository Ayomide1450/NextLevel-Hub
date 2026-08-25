/**
 * Parses an `Accept` header and decides whether the client prefers
 * `text/markdown` over `text/html` — the negotiation model
 * acceptmarkdown.com's audit checks for: send `Accept: text/markdown` (with
 * or without an explicit q-value) and get back a markdown representation
 * instead of the normal HTML page, at the same URL.
 *
 * Deliberately narrow (no generic Accept-header library) — this only ever
 * needs to compare two known media types, not implement full RFC 7231
 * content negotiation across arbitrary types.
 */
export function prefersMarkdown(acceptHeader: string | null | undefined): boolean {
  if (!acceptHeader) return false;

  const entries = acceptHeader
    .split(",")
    .map((part) => {
      const [rawType, ...params] = part.trim().split(";");
      const type = rawType.trim().toLowerCase();
      const qParam = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const parsedQ = qParam ? parseFloat(qParam.slice(2)) : 1;
      const q = Number.isFinite(parsedQ) ? parsedQ : 1;
      return { type, q };
    })
    .filter((e) => e.type.length > 0);

  const markdown = entries.find((e) => e.type === "text/markdown");
  if (!markdown || markdown.q <= 0) return false;

  // If html (or a wildcard covering it) is offered with a strictly higher
  // quality than markdown, the client still prefers html — e.g. a browser's
  // default Accept header lists text/html first with no markdown entry at
  // all, which the `.find` above already rejects, but a client that lists
  // both explicitly should have its stated preference honored.
  const competingHtml = entries.find((e) => e.type === "text/html" || e.type === "*/*");
  if (!competingHtml) return true;
  return markdown.q >= competingHtml.q;
}
