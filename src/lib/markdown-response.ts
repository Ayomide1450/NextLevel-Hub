/**
 * Shared response shape for every `/api/markdown/*` route — the markdown
 * representation served to agents that send `Accept: text/markdown` (see
 * src/proxy.ts's rewrite and src/lib/accept-negotiation.ts).
 *
 * `Vary: Accept, Accept-Encoding` is the acceptmarkdown.com-required part:
 * without it, a CDN/edge cache can serve whichever variant (HTML or
 * markdown) happened to land in cache first to every subsequent visitor,
 * regardless of what they actually asked for. src/proxy.ts also stamps this
 * same Vary value onto the outer (HTML) response for these same paths, so
 * both variants agree a cache must key on Accept.
 */
export function markdownResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      Vary: "Accept, Accept-Encoding",
      // These pages already render dynamically (see layout.tsx's headers()
      // comment) and are cheap Prisma reads — no point caching a second,
      // separate representation at the edge.
      "Cache-Control": "no-store",
    },
  });
}
