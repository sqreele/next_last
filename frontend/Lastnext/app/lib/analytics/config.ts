import 'server-only';
import type { TrackingConfig } from './tracking.mjs';

// Runtime server configuration: only this allowlisted object crosses the RSC boundary.
export function getTrackingConfig(): TrackingConfig {
  const production = process.env.NODE_ENV === 'production' && process.env.APP_ENV === 'production';
  return {
    production,
    adsId: production ? (process.env.GOOGLE_ADS_ID || '').trim() : '',
    analyticsId: production ? (process.env.GOOGLE_ANALYTICS_ID || '').trim() : '',
    labels: Object.fromEntries(['SIGNUP', 'DEMO', 'LEAD', 'PURCHASE'].map(name => [name.toLowerCase(),
      production ? (process.env[`GOOGLE_ADS_${name}_LABEL`] || '').trim() : '',
    ])),
  };
}
