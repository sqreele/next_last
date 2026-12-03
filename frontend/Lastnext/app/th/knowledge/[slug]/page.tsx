import { notFound } from "next/navigation";
import { KnowledgeArticle } from "@/app/components/marketing/KnowledgePage";
import { thaiGuides, guidePath } from "@/app/lib/knowledge-content";
import { knowledgeMetadata } from "@/app/lib/knowledge-metadata";
export const dynamicParams = false;
export function generateStaticParams() { return Object.keys(thaiGuides).map(slug => ({ slug })); }
type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const guide = thaiGuides[decodeURIComponent(slug)];
  if (!guide) return {};
  return knowledgeMetadata(guidePath(guide), guide.title, guide.description, "th");
}
export default async function Page({ params }: Props) {
  const { slug } = await params;
  const guide = thaiGuides[decodeURIComponent(slug)];
  if (!guide) notFound();
  return <KnowledgeArticle guide={guide} />;
}
