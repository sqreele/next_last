import { KnowledgeHub } from "@/app/components/marketing/KnowledgePage";
import { knowledgeMetadata } from "@/app/lib/knowledge-metadata";
export const metadata = knowledgeMetadata("/th/knowledge/", "คู่มืองานช่างและบำรุงรักษาโรงแรม", "แนวทางจัดแผน PM ส่งต่องาน และทบทวนข้อมูลฝ่ายช่าง พร้อมแม่แบบสำหรับปรับใช้ในโรงแรม", "th");
export default function Page() { return <KnowledgeHub locale="th" />; }
