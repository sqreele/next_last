import type { Metadata } from "next";
import HomepageClient from "@/app/HomepageClient";
import { seoConfig } from "@/app/lib/seo-config";

const description =
  "Hotel maintenance management software for work orders, preventive maintenance, asset records and engineering reports. Explore the StayMaint demo.";

export const metadata: Metadata = {
  title: { absolute: "Hotel Maintenance Management Software | StayMaint" },
  description,
  alternates: { canonical: "/" },
  openGraph: {
    title: "Hotel Maintenance Management Software | StayMaint",
    description,
    url: seoConfig.siteUrl,
    siteName: seoConfig.siteName,
    type: "website",
    locale: "en_US",
    images: seoConfig.openGraph.images,
  },
  twitter: {
    card: seoConfig.twitter.cardType,
    title: "Hotel Maintenance Management Software | StayMaint",
    description,
    creator: seoConfig.twitter.handle,
    images: seoConfig.openGraph.images.map((image) => image.url),
  },
};

const homepageSchema = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${seoConfig.siteUrl}/#organization`, name: seoConfig.siteName, url: seoConfig.siteUrl, logo: `${seoConfig.siteUrl}/branding/logo-mark-flat.svg` },
    { "@type": "WebSite", "@id": `${seoConfig.siteUrl}/#website`, name: seoConfig.siteName, url: seoConfig.siteUrl, publisher: { "@id": `${seoConfig.siteUrl}/#organization` } },
    { "@type": "SoftwareApplication", name: seoConfig.siteName, url: seoConfig.siteUrl, applicationCategory: "BusinessApplication", operatingSystem: "Web", description, publisher: { "@id": `${seoConfig.siteUrl}/#organization` } },
  ],
};

export default function Homepage() {
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(homepageSchema) }} /><HomepageClient /></>;
}
