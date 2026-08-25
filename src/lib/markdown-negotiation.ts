import { GET as getMarkdownHome } from "@/app/md/home/route";
import { GET as getMarkdownAbout } from "@/app/md/about/route";
import { GET as getMarkdownOpportunities } from "@/app/md/opportunities/route";
import { GET as getMarkdownOpportunity } from "@/app/md/opportunities/[id]/route";

/**
 * Every path this site can serve a text/markdown representation of.
 * Deliberately an allowlist, not "any 404-shaped path" — a path this site
 * legitimately serves as HTML but has no markdown route for (e.g. /pricing)
 * must keep rendering its normal page, not a false 404, just because an
 * agent asked for markdown.
 */
export function isMarkdownEligible(pathname: string): boolean {
  return pathname === "/" || pathname === "/about" || pathname === "/opportunities" || /^\/opportunities\/[^/]+$/.test(pathname);
}

/**
 * Calls the matching /md/* route handler's GET() function DIRECTLY — not
 * via NextResponse.rewrite(). Three earlier attempts (a different target
 * path, a private `_`-prefixed folder, `req.nextUrl.clone()` instead of a
 * plain URL) all produced the exact same symptom in production: a visible
 * 308 redirect with Location + Refresh headers instead of a transparent
 * rewrite, confirmed live every time. That's not a bug in any of those
 * attempts — it's a real, open Next.js bug
 * (github.com/vercel/next.js/issues/91844 and /91845): NextResponse.rewrite()
 * in middleware, under Vercel's standalone-style serving, always falls back
 * to a visible redirect, regardless of the target. No application-level fix
 * to the rewrite call changes that.
 *
 * Vercel runtime logs confirmed this middleware already executes as Node.js
 * (`serverless-middleware`, not `edge-function`) — so the original
 * "Prisma needs Node, middleware doesn't have it, hence rewrite to a route
 * handler" constraint doesn't apply here. Importing and calling each /md/*
 * route's GET() directly sidesteps NextResponse.rewrite() entirely, so the
 * upstream bug never gets a chance to fire. The /md/* files stay in place
 * (still directly reachable, still disallowed in robots.txt) — this just
 * changes how they're invoked for content negotiation.
 */
export async function markdownResponseFor(req: Request, pathname: string): Promise<Response | null> {
  if (pathname === "/") return getMarkdownHome();
  if (pathname === "/about") return getMarkdownAbout();
  if (pathname === "/opportunities") return getMarkdownOpportunities();
  const opportunityMatch = pathname.match(/^\/opportunities\/([^/]+)$/);
  if (opportunityMatch) {
    return getMarkdownOpportunity(req, { params: Promise.resolve({ id: opportunityMatch[1] }) });
  }
  return null;
}
