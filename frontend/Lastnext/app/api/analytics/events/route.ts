import { NextRequest, NextResponse } from 'next/server';
import { getCompatServerSession } from '@/app/lib/auth0/server-session';
import { backendFetch } from '@/app/lib/backend-fetch';
import { getTrackingConfig } from '@/app/lib/analytics/config';

export const dynamic = 'force-dynamic';
export async function POST(request: NextRequest) {
  const empty = () => NextResponse.json({ events: [] }, { headers: { 'Cache-Control': 'private, no-store' } });
  const config = getTrackingConfig();
  // Nginx overwrites Host and X-Forwarded-Proto. The internal Next URL can be HTTP.
  const host = request.headers.get('host');
  const protocol = request.headers.get('x-forwarded-proto') || request.nextUrl.protocol.replace(':', '');
  if (!config.production || protocol !== 'https'
    || !['staymaint.com', 'www.staymaint.com'].includes(host || '')
    || request.headers.get('origin') !== `https://${host}`) return empty();
  const session = await getCompatServerSession();
  if (!session?.user?.accessToken) return empty();
  try {
    if (Number(request.headers.get('content-length') || 0) > 2048) return empty();
    const payload = await request.json();
    const channels = Object.fromEntries(['sign_up', 'purchase'].map(event => {
      const allowed = [];
      if (/^G-[A-Z0-9]+$/.test(config.analyticsId) && payload.channels?.[event]?.includes('analytics')) allowed.push('analytics');
      const label = config.labels[event === 'sign_up' ? 'signup' : 'purchase'];
      if (/^AW-\d+$/.test(config.adsId) && /^[A-Za-z0-9_-]+$/.test(label) && payload.channels?.[event]?.includes('ads')) allowed.push('ads');
      return [event, allowed];
    }));
    const response = await backendFetch(`${process.env.NEXT_PRIVATE_API_URL || 'http://backend:8000'}/api/v1/analytics/events/`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.user.accessToken}` },
      body: JSON.stringify({ channels }), cache: 'no-store',
    });
    if (!response.ok) return empty();
    return NextResponse.json(await response.json(), { headers: { 'Cache-Control': 'private, no-store' } });
  } catch { return empty(); }
}
