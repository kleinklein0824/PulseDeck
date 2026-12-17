import { NextRequest, NextResponse } from 'next/server';
import { canReadPublic } from '@/lib/auth';
import { getWorkbenchData } from '@/lib/workbench';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const projectId = sp.get('projectId') || undefined;
  const days = Number(sp.get('days') || 90);

  const data = await getWorkbenchData(projectId, Number.isFinite(days) ? days : 90);
  return NextResponse.json(data);
}
