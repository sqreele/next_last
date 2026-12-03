import type { Metadata } from "next";
import { seoConfig } from "./seo-config";
import { getKnowledgeAlternates } from "./knowledge-routes.mjs";
export function knowledgeMetadata(path: string, title: string, description: string, locale: "en" | "th"): Metadata {
  return { title, description, alternates: getKnowledgeAlternates(path, seoConfig.siteUrl),
    openGraph: { title, description, url: new URL(path, seoConfig.siteUrl).href, type: "website", locale: locale === "th" ? "th_TH" : "en_US", siteName: "StayMaint", images: seoConfig.openGraph.images },
    twitter: { card: "summary_large_image", title, description, images: seoConfig.openGraph.images.map(image => image.url) },
  };
}
