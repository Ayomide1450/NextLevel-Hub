import type { MetadataRoute } from "next";
import { prisma } from "@/lib/prisma";

const APP_URL = process.env.NEXTAUTH_URL || "https://www.nextlevelhub.xyz";

// Next.js's built-in sitemap convention — this file, at src/app/sitemap.ts,
// automatically serves as /sitemap.xml. No manual XML generation needed.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const opportunities = await prisma.opportunity.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 5000, // a sane ceiling — sitemaps are conventionally capped around this size
  });

  const staticPages: MetadataRoute.Sitemap = [
    { url: APP_URL, lastModified: new Date(), changeFrequency: "daily", priority: 1 },
    { url: `${APP_URL}/opportunities`, lastModified: new Date(), changeFrequency: "daily", priority: 0.9 },
    { url: `${APP_URL}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${APP_URL}/contact`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${APP_URL}/careers`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${APP_URL}/login`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${APP_URL}/signup`, changeFrequency: "yearly", priority: 0.3 },
  ];

  const opportunityPages: MetadataRoute.Sitemap = opportunities.map((o) => ({
    url: `${APP_URL}/opportunities/${o.id}`,
    lastModified: o.createdAt,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  return [...staticPages, ...opportunityPages];
}
