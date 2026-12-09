"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ANALYTICS_CONSENT_KEY, trackPublicConversion } from "@/app/lib/conversion-events.mjs";

export function PublicAnalytics({ locale = "en" }: { locale?: "en" | "th" }) {
  const pathname = usePathname();
  const [consent, setConsent] = useState("denied");
  const [restricted, setRestricted] = useState(false);
  const thai = locale === "th";
  useEffect(() => {
    try { setConsent(localStorage.getItem(ANALYTICS_CONSENT_KEY) || "denied"); } catch { /* Off when storage is unavailable. */ }
    setRestricted(navigator.doNotTrack === "1" || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true);
    const clicked = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest("a[data-conversion]");
      if (link) trackPublicConversion(link.getAttribute("data-conversion") || "", link.getAttribute("data-location") || "body");
    };
    document.addEventListener("click", clicked);
    return () => document.removeEventListener("click", clicked);
  }, [pathname]);
  function choose(next: string) {
    try { localStorage.setItem(ANALYTICS_CONSENT_KEY, next); setConsent(next); } catch { setConsent("denied"); }
    window.dispatchEvent(new Event('staymaint:analytics-consent'));
  }
  return <aside aria-label={thai ? "ตัวเลือกการวัดผล" : "Analytics preferences"} className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-5 text-xs text-muted-foreground">
    <p>{thai ? "การวัดผลปุ่มและแบบฟอร์มเป็นทางเลือก ไม่ส่งข้อมูลที่กรอกในฟอร์ม" : "Optional button and form measurement. Form contents are excluded."}</p>
    {restricted ? <span>{thai ? "ปิดตามการตั้งค่าความเป็นส่วนตัวของเบราว์เซอร์" : "Off: your browser privacy preference is respected."}</span> : <>
      <button type="button" className="min-h-11 rounded border px-3" aria-pressed={consent === "granted"} onClick={() => choose("granted")}>{thai ? "อนุญาตการวัดผล" : "Allow conversion measurement"}</button>
      <button type="button" className="min-h-11 rounded border px-3" aria-pressed={consent !== "granted"} onClick={() => choose("denied")}>{thai ? "ปิดการวัดผล" : "Keep measurement off"}</button>
    </>}
  </aside>;
}
