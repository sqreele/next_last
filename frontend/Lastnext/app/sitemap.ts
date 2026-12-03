import type { MetadataRoute } from "next";

import {
  englishMarketingPages,
  thaiMarketingPages,
} from "@/app/lib/marketing-pages";
import { KNOWLEDGE_ROUTES, getKnowledgeAlternates } from "@/app/lib/knowledge-routes.mjs";
import { getMarketingAlternates } from "@/app/lib/public-seo.mjs";
import { seoConfig } from "@/app/lib/seo-config";

const urlFor = (path = "") => new URL(path, `${seoConfig.siteUrl}/`).href;

/**
 * Public, canonical pages only. Authenticated dashboards, reports, and other
 * tenant-specific URLs are deliberately excluded from search indexing.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const corePages: MetadataRoute.Sitemap = [
    {
      url: urlFor(),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: urlFor("contact/"),
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: urlFor("pricing/"),
      changeFrequency: "weekly",
      priority: 0.8,
    },
  ];

  const englishPages: MetadataRoute.Sitemap = Object.values(
    englishMarketingPages,
  ).map((page) => ({
    url: urlFor(`${page.slug}/`),
    alternates: { languages: getMarketingAlternates(page.slug, "en", seoConfig.siteUrl).languages },
    changeFrequency: "monthly",
    priority: 0.8,
  }));

  const thaiPages: MetadataRoute.Sitemap = Object.values(thaiMarketingPages).map(
    (page) => ({
      url: urlFor(`th/${page.slug}/`),
      alternates: { languages: getMarketingAlternates(page.slug, "th", seoConfig.siteUrl).languages },
      changeFrequency: "monthly",
      priority: 0.8,
    }),
  );

  const knowledgePages: MetadataRoute.Sitemap = KNOWLEDGE_ROUTES.map(route => ({
    url: urlFor(route.path), changeFrequency: "monthly", priority: 0.6,
    alternates: { languages: getKnowledgeAlternates(route.path, seoConfig.siteUrl).languages },
  }));
  return [...corePages, ...englishPages, ...thaiPages, ...knowledgePages];
}
