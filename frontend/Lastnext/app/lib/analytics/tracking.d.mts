export type Consent = Record<'analytics_storage' | 'ad_storage' | 'ad_user_data' | 'ad_personalization', 'granted' | 'denied'>;
export type TrackingConfig = { production: boolean; adsId: string; analyticsId: string };
export const DENIED_CONSENT: Readonly<Consent>;
export const DEMO_VIEW_WINDOW_MS: number;
export function productionAllowed(settings: TrackingConfig, location: { protocol: string; hostname: string }): boolean;
export function initializeTracking(settings: TrackingConfig): void;
export function updateTrackingConsent(choice: Partial<Consent>): void;
export function trackingChannels(event: string): string[];
export function trackDemoView(): boolean;
