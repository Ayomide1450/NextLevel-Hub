import type { MetadataRoute } from "next";

const APP_URL = process.env.NEXTAUTH_URL || "https://www.nextlevelhub.xyz";

// Next.js's built-in robots convention — this file automatically serves as
// /robots.txt. Disallows crawling of authenticated app areas, admin,
// recruiter dashboards, and API routes — none of that is meant to be
// indexed, and search engines hitting login-gated pages wastes crawl budget.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // /_markdown/ powers markdown content negotiation (see src/proxy.ts) —
      // only ever reached by rewrite when a request's own Accept header asks
      // for it, never meant to be crawled/indexed as its own separate path.
      disallow: ["/app/", "/admin/", "/recruiter/", "/api/", "/interview/", "/_markdown/"],
    },
    sitemap: `${APP_URL}/sitemap.xml`,
  };
}
