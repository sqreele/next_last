import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Retired: cached clients must never claim or replay the previous conversions.
export async function POST() {
  return NextResponse.json({ events: [] }, { headers: { 'Cache-Control': 'private, no-store' } });
}
