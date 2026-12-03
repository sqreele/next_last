import { KnowledgeHub } from "@/app/components/marketing/KnowledgePage";
import { knowledgeMetadata } from "@/app/lib/knowledge-metadata";
export const metadata = knowledgeMetadata("/knowledge/", "Hotel Engineering Knowledge Hub", "Hotel engineering guides, preventive maintenance plans, work-order workflows and maintenance KPI definitions with editable templates.", "en");
export default function Page() { return <KnowledgeHub locale="en" />; }
