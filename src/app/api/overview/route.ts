import { NextRequest, NextResponse } from 'next/server';
import { canReadPublic } from '@/lib/auth';
import { getOverviewData, type VscodeMode } from '@/lib/analytics';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const data = await getOverviewData({
    projectId: sp.get('projectId') || undefined,
    projectSlug: sp.get('projectSlug') || undefined,
    from: sp.get('from') || undefined,
    to: sp.get('to') || undefined,
    vscodeMode: (sp.get('vscodeMode') as VscodeMode) || 'installs',
  });

  return NextResponse.json(data);
}
