import { NextRequest, NextResponse } from 'next/server';
import { canReadPublic } from '@/lib/auth';
import { getAuthenticityData, type AuthenticityPreset } from '@/lib/authenticity';

export const dynamic = 'force-dynamic';

function parsePreset(raw: string | null): AuthenticityPreset | undefined {
  if (raw === 'conservative' || raw === 'balanced' || raw === 'relaxed') {
    return raw;
  }
  return undefined;
}

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const projectId = sp.get('projectId') || undefined;
  const rawDays = Number(sp.get('days') || 90);
  const days = Number.isFinite(rawDays) ? rawDays : 90;
  const presetOverride = parsePreset(sp.get('preset'));

  const data = await getAuthenticityData({
    projectId,
    days,
    presetOverride,
  });
  return NextResponse.json(data);
}
