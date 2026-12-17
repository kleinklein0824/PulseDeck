import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { runSync } from '@/collectors/sync-orchestrator';
import { isAdminRequest, isCronRequest } from '@/lib/auth';
import {
  computeCurrentLiveSummary,
  evaluatePopupDirective,
  recordLiveEvent,
} from '@/lib/live-monitor';
import { getLiveMonitorConfig } from '@/lib/settings';

const PollSchema = z
  .object({
    reason: z.enum(['startup', 'poll', 'manual']).optional().default('poll'),
    forceAll: z.boolean().optional(),
    forcePopup: z.boolean().optional(),
    projectId: z.string().optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req) && !isCronRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = PollSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid poll payload' }, { status: 400 });
  }

  const reason = parsed.data?.reason ?? 'poll';
  const forceAll = Boolean(parsed.data?.forceAll);
  const forcePopup = Boolean(parsed.data?.forcePopup);
  const projectId = parsed.data?.projectId;

  const config = await getLiveMonitorConfig();
  const sync = await runSync({
    triggerType: reason,
    lightweight: reason === 'poll' && !forceAll,
    projectId,
  });

  if (sync.skipped) {
    const summary = await computeCurrentLiveSummary();
    return NextResponse.json({
      skipped: true,
      config,
      summary,
      shouldNotify: false,
      popup: null,
    });
  }

  const snapshot = sync.liveSnapshot;
  if (!snapshot) {
    const summary = await computeCurrentLiveSummary();
    return NextResponse.json({
      skipped: false,
      sync,
      snapshot: null,
      summary,
      shouldNotify: false,
      popup: null,
      config,
    });
  }

  const directive = evaluatePopupDirective(snapshot, config, {
    reason,
    forcePopup,
  });

  if (directive.eventType && sync.totalTargets > 0) {
    const firstHighlight = directive.popup?.highlights[0] ?? snapshot.changes[0];
    const savedEvent = await recordLiveEvent({
      runId: sync.runId,
      eventType: directive.eventType,
      severity: directive.severity,
      projectId: firstHighlight?.projectId ?? null,
      targetId: firstHighlight?.targetId ?? null,
      title: directive.popup?.title ?? '数据刷新完成',
      message:
        directive.popup?.subtitle ??
        `累计 ${snapshot.totalCumulative} · 今日 +${snapshot.todayDownloads}`,
      totalCumulative: snapshot.totalCumulative,
      todayDownloads: snapshot.todayDownloads,
      deltaDownloads: snapshot.deltaDownloads,
      deltaStars: snapshot.deltaStars,
      details: {
        highlights: directive.popup?.highlights ?? [],
        targetRoute: directive.popup?.targetRoute ?? '/',
        latestCompletedDayDownloads: snapshot.latestCompletedDayDownloads,
        latestCompletedDayDate: snapshot.latestCompletedDayDate,
        totalStars: snapshot.totalStars,
      },
    });

    if (directive.popup) {
      directive.popup.eventId = savedEvent.id;
    }
  }

  return NextResponse.json({
    skipped: false,
    sync: {
      runId: sync.runId,
      totalTargets: sync.totalTargets,
      succeeded: sync.succeeded,
      failed: sync.failed,
      alertsTriggered: sync.alertsTriggered,
    },
    snapshot,
    shouldNotify: directive.shouldNotify,
    popup: directive.popup,
    config,
  });
}
