import { NextRequest, NextResponse } from 'next/server';
import { isSyncInProgress } from '@/collectors/sync-orchestrator';
import { canReadPublic, isCronRequest } from '@/lib/auth';
import { computeCurrentLiveSummary, listLiveEvents } from '@/lib/live-monitor';
import { getLiveMonitorConfig } from '@/lib/settings';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req) && !isCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const limitParam = Number(req.nextUrl.searchParams.get('limit') || '30');
  const limit = Number.isFinite(limitParam) ? limitParam : 30;

  const [config, summary, eventFeed] = await Promise.all([
    getLiveMonitorConfig(),
    computeCurrentLiveSummary(),
    listLiveEvents(limit),
  ]);

  return NextResponse.json({
    config,
    summary,
    events: eventFeed.events,
    unreadCount: eventFeed.unreadCount,
    syncInProgress: isSyncInProgress(),
    timestamp: Date.now(),
  });
}
