'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { ANALYTICS_CONSENT_KEY } from '@/app/lib/conversion-events.mjs';
import {
  initializeTracking, updateTrackingConsent, trackingChannels, trackEvent, trackDemoView,
  type Consent, type TrackingConfig, type Payment,
} from '@/app/lib/analytics/tracking.mjs';

export function GoogleTracking({ config }: { config: TrackingConfig }) {
  const pathname = usePathname();
  useEffect(() => {
    initializeTracking(config);
    const collect = async () => {
      if (pathname === '/demo' || pathname === '/demo/') trackDemoView();
      const channels = Object.fromEntries(['sign_up', 'purchase'].map(event => [event, trackingChannels(event)]));
      if (!Object.values(channels).some(value => value.length)) return;
      try {
        const response = await fetch('/api/analytics/events/', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ channels }), cache: 'no-store',
        });
        if (!response.ok) return;
        const payload = await response.json();
        for (const item of payload.events || []) {
          trackEvent(item.event, item.id, item.payment as Payment | undefined, item.channels);
        }
      } catch { /* Analytics must never affect application flows. */ }
    };
    const onConsent = (event: Event) => {
      const restricted = navigator.doNotTrack === '1'
        || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
      updateTrackingConsent(restricted ? {} : (event as CustomEvent<Partial<Consent>>).detail);
      void collect();
    };
    const syncPublicConsent = () => {
      let granted = false;
      try { granted = localStorage.getItem(ANALYTICS_CONSENT_KEY) === 'granted'; } catch { /* Denied without storage. */ }
      onConsent(new CustomEvent('staymaint:consent', { detail: {
        analytics_storage: granted ? 'granted' : 'denied',
        // The existing public preference authorizes analytics only.
        ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
      } }));
    };
    const onStorage = (event: StorageEvent) => { if (!event.key || event.key === ANALYTICS_CONSENT_KEY) syncPublicConsent(); };
    window.addEventListener('staymaint:consent', onConsent);
    window.addEventListener('staymaint:analytics-consent', syncPublicConsent);
    window.addEventListener('storage', onStorage);
    syncPublicConsent();
    // Covers verified payments arriving after the browser returns from Stripe.
    const timer = pathname.startsWith('/dashboard/settings/billing') ? window.setInterval(() => void collect(), 15000) : undefined;
    return () => {
      window.removeEventListener('staymaint:consent', onConsent);
      window.removeEventListener('staymaint:analytics-consent', syncPublicConsent);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(timer);
    };
  }, [config, pathname]);
  return null;
}
