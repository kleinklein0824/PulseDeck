import { NextRequest, NextResponse } from 'next/server';
import { canReadPublic } from '@/lib/auth';
import { getTimeseriesData, type Granularity, type VscodeMode } from '@/lib/analytics';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const targetIdsParam = sp.get('targetIds');
  const targetIds = targetIdsParam
    ? targetIdsParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const data = await getTimeseriesData({
    projectId: sp.get('projectId') || undefined,
    targetIds,
    from: sp.get('from') || undefined,
    to: sp.get('to') || undefined,
    granularity: (sp.get('granularity') as Granularity) || 'day',
    mode: sp.get('mode') === 'cumulative' ? 'cumulative' : 'daily',
    groupBy: (sp.get('groupBy') as 'platform' | 'target' | 'project') || 'platform',
    vscodeMode: (sp.get('vscodeMode') as VscodeMode) || 'installs',
  });

  return NextResponse.json(data);
}
