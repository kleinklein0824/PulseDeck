import { NextRequest, NextResponse } from 'next/server';
import { reconcileProjectData } from '@/collectors/reconcile';
import { canReadPublic } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const projectId = sp.get('projectId') || undefined;
  const live = sp.get('live') === '1';

  const report = await reconcileProjectData(projectId, live);
  return NextResponse.json(report);
}
