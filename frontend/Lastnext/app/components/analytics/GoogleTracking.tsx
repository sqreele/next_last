'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { ANALYTICS_CONSENT_KEY } from '@/app/lib/conversion-events.mjs';
import { ADS_CONSENT_KEY, CONSENT_PREFERENCES_EVENT, readConsentPreferences, googleConsentForPreferences } from '@/app/lib/analytics/consent.mjs';
import {
  initializeTracking, updateTrackingConsent, trackDemoView,
  type Consent, type TrackingConfig,
} from '@/app/lib/analytics/tracking.mjs';

export function GoogleTracking({ config }: { config: TrackingConfig }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const debugging = searchParams.has('gtm_debug') || searchParams.has('_dbg');
  useEffect(() => {
    initializeTracking(config);
    const onConsent = (event: Event) => {
      const restricted = navigator.doNotTrack === '1'
        || (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
      updateTrackingConsent(restricted ? {} : (event as CustomEvent<Partial<Consent>>).detail);
      trackDemoView();
    };
    const syncPublicConsent = () => {
      let preferences;
      try { preferences = readConsentPreferences(localStorage, navigator); }
      catch { preferences = readConsentPreferences(null, navigator); }
      onConsent(new CustomEvent('staymaint:consent', { detail: googleConsentForPreferences(preferences) }));
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === ANALYTICS_CONSENT_KEY || event.key === ADS_CONSENT_KEY) syncPublicConsent();
    };
    window.addEventListener('staymaint:consent', onConsent);
    window.addEventListener(CONSENT_PREFERENCES_EVENT, syncPublicConsent);
    window.addEventListener('storage', onStorage);
    syncPublicConsent();
    return () => {
      window.removeEventListener('staymaint:consent', onConsent);
      window.removeEventListener(CONSENT_PREFERENCES_EVENT, syncPublicConsent);
      window.removeEventListener('storage', onStorage);
    };
  }, [config, pathname, debugging]);
  return null;
}
