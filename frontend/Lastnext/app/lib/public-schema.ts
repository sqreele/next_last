import { seoConfig } from "./seo-config";
export const absolutePublicUrl = (path: string) => new URL(path, `${seoConfig.siteUrl}/`).href;
export function publicPageSchema(path: string, title: string, description: string, locale: "en" | "th", article = false) {
  const url = absolutePublicUrl(path);
  const hub = locale === "th" ? "/th/knowledge/" : "/knowledge/";
  const crumbs = [{ "@type": "ListItem", position: 1, name: "StayMaint", item: absolutePublicUrl("/") }];
  if (article) crumbs.push({ "@type": "ListItem", position: 2, name: locale === "th" ? "คู่มืองานช่างโรงแรม" : "Knowledge Hub", item: absolutePublicUrl(hub) });
  crumbs.push({ "@type": "ListItem", position: crumbs.length + 1, name: title, item: url });
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": article ? "Article" : "WebPage", "@id": `${url}#page`, url, name: title, ...(article ? { headline: title, author: { "@type": "Organization", name: "StayMaint", url: seoConfig.siteUrl } } : {}), description, inLanguage: locale, isPartOf: { "@id": `${seoConfig.siteUrl}/#website` } },
      { "@type": "BreadcrumbList", itemListElement: crumbs },
    ],
  };
}
export function schemaJson(value: unknown) { return JSON.stringify(value).replace(/</g, "\\u003c"); }
