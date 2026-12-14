"use client";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ANALYTICS_CONSENT_KEY, trackPublicConversion } from "@/app/lib/conversion-events.mjs";
import { ADS_CONSENT_KEY, CONSENT_PREFERENCES_EVENT, readConsentPreferences, writeConsentPreference, type ConsentCategory } from "@/app/lib/analytics/consent.mjs";

export function PublicAnalytics({ locale = "en" }: { locale?: "en" | "th" }) {
  const pathname = usePathname();
  const [consent, setConsent] = useState("denied");
  const [adsConsent, setAdsConsent] = useState("denied");
  const [restricted, setRestricted] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const thai = locale === "th";
  const syncPreferences = useCallback(() => {
    let preferences;
    try { preferences = readConsentPreferences(localStorage, navigator); }
    catch { preferences = readConsentPreferences(null, navigator); }
    setConsent(preferences.analytics);
    setAdsConsent(preferences.ads);
    setRestricted(preferences.restricted);
  }, []);
  useEffect(() => {
    syncPreferences();
    const storageChanged = (event: StorageEvent) => {
      if (!event.key || event.key === ANALYTICS_CONSENT_KEY || event.key === ADS_CONSENT_KEY) syncPreferences();
    };
    const clicked = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest("a[data-conversion]");
      if (link) trackPublicConversion(link.getAttribute("data-conversion") || "", link.getAttribute("data-location") || "body");
    };
    document.addEventListener("click", clicked);
    window.addEventListener('storage', storageChanged);
    window.addEventListener(CONSENT_PREFERENCES_EVENT, syncPreferences);
    return () => {
      document.removeEventListener("click", clicked);
      window.removeEventListener('storage', storageChanged);
      window.removeEventListener(CONSENT_PREFERENCES_EVENT, syncPreferences);
    };
  }, [pathname, syncPreferences]);
  function choose(category: ConsentCategory, next: 'granted' | 'denied') {
    let saved = false;
    try { saved = writeConsentPreference(localStorage, category, next); } catch { /* Denied without storage. */ }
    setSaveError(!saved);
    syncPreferences();
    window.dispatchEvent(new Event(CONSENT_PREFERENCES_EVENT));
  }
  return <aside aria-label={thai ? "ตัวเลือกการวัดผล" : "Analytics preferences"} className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-5 text-xs text-muted-foreground">
    <p>{thai ? "การวัดผลปุ่มและแบบฟอร์มเป็นทางเลือก ไม่ส่งข้อมูลที่กรอกในฟอร์ม" : "Optional button and form measurement. Form contents are excluded."}</p>
    {restricted ? <span>{thai ? "ปิดตามการตั้งค่าความเป็นส่วนตัวของเบราว์เซอร์" : "Off: your browser privacy preference is respected."}</span> : <>
      <button type="button" className="min-h-11 rounded border px-3" aria-pressed={consent === "granted"} onClick={() => choose('analytics', "granted")}>{thai ? "อนุญาตการวัดผล" : "Allow conversion measurement"}</button>
      <button type="button" className="min-h-11 rounded border px-3" aria-pressed={consent !== "granted"} onClick={() => choose('analytics', "denied")}>{thai ? "ปิดการวัดผล" : "Keep measurement off"}</button>
      <fieldset className="w-full space-y-2 border-t pt-3">
        <legend className="font-semibold">{thai ? "การวัดผล Google Ads (ไม่บังคับ)" : "Google Ads measurement (optional)"}</legend>
        <p>{thai ? "อนุญาตคุกกี้และการวัดผล Google Ads เพื่อวัดการสมัครสำเร็จ ไม่ส่งข้อมูลที่กรอกในฟอร์มหรือข้อมูลการดำเนินงานโรงแรม และไม่เปิดโฆษณาเฉพาะบุคคล" : "Allow Google Ads cookies and measurement of successful signups. Form contents and hotel operational data are excluded. Personalized ads stay off."}</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" className="min-h-11 rounded border px-3 aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:text-foreground" aria-pressed={adsConsent === "granted"} onClick={() => choose('ads', 'granted')}>{thai ? "อนุญาตการวัดผล Google Ads" : "Allow Google Ads measurement"}</button>
          <button type="button" className="min-h-11 rounded border px-3 aria-pressed:bg-muted aria-pressed:font-semibold aria-pressed:text-foreground" aria-pressed={adsConsent !== "granted"} onClick={() => choose('ads', 'denied')}>{thai ? "ปิดการวัดผล Google Ads" : "Keep Google Ads off"}</button>
        </div>
        <p role="status">{thai
          ? `สถานะการยินยอม Google Ads: ${adsConsent === 'granted' ? 'อนุญาตแล้ว' : 'ปิดอยู่'}`
          : `Google Ads consent: ${adsConsent === 'granted' ? 'Allowed' : 'Off'}`}</p>
      </fieldset>
    </>}
    {saveError && <p role="alert">{thai ? "บันทึกตัวเลือกไม่ได้ โปรดตรวจสอบว่าเบราว์เซอร์อนุญาตพื้นที่จัดเก็บสำหรับเว็บไซต์นี้" : "Could not save your choice. Check that your browser allows storage for this website."}</p>}
  </aside>;
}
