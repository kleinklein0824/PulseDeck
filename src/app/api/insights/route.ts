import { NextRequest, NextResponse } from 'next/server';
import { canReadPublic } from '@/lib/auth';
import { getInsightsData } from '@/lib/insights';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const projectId = sp.get('projectId') || undefined;
  const days = Number(sp.get('days') || 365);

  const data = await getInsightsData(projectId, Number.isFinite(days) ? days : 365);
  return NextResponse.json(data);
}
