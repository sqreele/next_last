export const ANALYTICS_CONSENT_KEY: string;
export const CONVERSION_EVENTS: readonly string[];
export function conversionPayload(event: string, pathname: string, location: string, privacy: {consent?: string | null; doNotTrack?: string | null; globalPrivacyControl?: boolean}): {event: string; page_path: string; placement: string} | null;
export function trackPublicConversion(event: string, location?: string): boolean;
