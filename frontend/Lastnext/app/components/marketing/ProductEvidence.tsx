import Image from "next/image";
import Link from "next/link";
export function ProductEvidence({ locale = "en", report = false }: { locale?: "en" | "th"; report?: boolean }) {
  const thai = locale === "th";
  return <section className="mx-auto max-w-6xl space-y-5 px-4 py-12">
    <h2 className="text-2xl font-semibold">{thai ? "ดูขั้นตอนจากหน้าจอ StayMaint จริง" : "See the actual StayMaint workflow"}</h2>
    <figure className="overflow-hidden rounded-xl border bg-card">
      <Image src={report ? "/screenshots/public-demo-report.jpg" : "/screenshots/public-demo-work-orders.jpg"} width={1280} height={900} sizes="(max-width: 768px) 100vw, 1100px" className="h-auto w-full" alt={thai ? (report ? "หน้ารายงาน StayMaint จากข้อมูลสาธิตสาธารณะ แสดงตัวกรองและสรุปจำนวนใบงาน" : "รายการใบงาน StayMaint จากข้อมูลสาธิตสาธารณะ แสดงสถานะและรายการงาน") : (report ? "StayMaint public demo report with filters and work-order summaries using sample data" : "StayMaint public demo work-order list showing job statuses and sample maintenance requests")} />
      <figcaption className="px-4 py-3 text-sm text-muted-foreground">{thai ? "ภาพหน้าจอจาก Live Demo สาธารณะ ใช้ข้อมูลตัวอย่าง ไม่ใช่ข้อมูลหรือผลลัพธ์ของลูกค้า" : "Captured from the public live demo with sample data. This is not customer data or a customer outcome."}</figcaption>
    </figure>
    <p>{thai ? "ดูใบงาน สถานะ และตัวอย่างรายงานก่อนเริ่มใช้งานกับโรงแรมของคุณ" : "Inspect work orders, status changes and sample reports before setting up your own property."}</p>
    <Link className="inline-flex min-h-11 items-center text-primary underline" href={report ? "/demo/report/" : "/demo/jobs/"} data-conversion="walkthrough_open" data-location="body">{thai ? "เปิดตัวอย่างการใช้งาน" : "Open the product walkthrough"}</Link>
  </section>;
}
