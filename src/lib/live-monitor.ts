import { nanoid } from 'nanoid';
import { and, desc, eq, inArray, notInArray } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { dailyMetrics, liveEvents, targets } from '@/db/schema';
import { utcDaysAgo, utcToday } from '@/collectors/delta-engine';
import { getOverviewData } from '@/lib/analytics';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import type {
  CurrentLiveSummary,
  LiveEventRecord,
  LiveEventSeverity,
  LiveEventType,
  LiveMonitorConfig,
  LivePopupHighlight,
  LivePopupPayload,
  LiveSyncSnapshot,
  MilestoneCrossedItem,
  TargetChangeItem,
} from '@/lib/live-monitor-types';

export * from '@/lib/live-monitor-types';

const DOWNLOAD_MILESTONES = [
  100, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000,
  500_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000,
  100_000_000, 500_000_000, 1_000_000_000,
];

const STAR_MILESTONES = [
  50, 100, 250, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000,
  250_000, 500_000, 1_000_000,
];

export function isWithinQuietHours(
  hour: number,
  enabled: boolean,
  startHour: number,
  endHour: number
): boolean {
  if (!enabled) return false;
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return false;
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  // Wraps across midnight, e.g. 23 -> 8
  return hour >= startHour || hour < endHour;
}

export function detectCrossedMilestones(
  prevValue: number,
  nextValue: number,
  metric: 'downloads' | 'stars'
): MilestoneCrossedItem[] {
  if (prevValue <= 0 || nextValue <= prevValue) {
    return [];
  }

  const ladder = metric === 'downloads' ? DOWNLOAD_MILESTONES : STAR_MILESTONES;
  const crossed = ladder.filter((m) => prevValue < m && nextValue >= m);

  if (crossed.length > 0) {
    return [
      {
        metric,
        threshold: crossed[crossed.length - 1],
        prevValue,
        nextValue,
      },
    ];
  }

  const maxPreset = ladder[ladder.length - 1];
  if (nextValue > maxPreset && prevValue >= maxPreset) {
    const exp = Math.pow(10, Math.floor(Math.log10(prevValue)));
    const nextStep = Math.floor(prevValue / exp + 1) * exp;
    if (prevValue < nextStep && nextValue >= nextStep) {
      const highestStep = Math.floor(nextValue / exp) * exp;
      return [
        {
          metric,
          threshold: highestStep,
          prevValue,
          nextValue,
        },
      ];
    }
  }

  return [];
}

function buildHighlights(changes: TargetChangeItem[]): LivePopupHighlight[] {
  const ranked = [...changes]
    .filter(
      (c) =>
        c.deltaDownloads > 0 ||
        c.deltaStars > 0 ||
        c.versionChanged ||
        (c.rankDelta ?? 0) > 0
    )
    .sort((a, b) => {
      if (b.deltaDownloads !== a.deltaDownloads) return b.deltaDownloads - a.deltaDownloads;
      if (b.deltaStars !== a.deltaStars) return b.deltaStars - a.deltaStars;
      if (b.versionChanged !== a.versionChanged) return Number(b.versionChanged) - Number(a.versionChanged);
      return (b.rankDelta ?? 0) - (a.rankDelta ?? 0);
    });

  return ranked.slice(0, 3).map((c) => ({
    targetId: c.targetId,
    projectId: c.projectId,
    projectSlug: c.projectSlug,
    projectName: c.projectName,
    platform: c.platform,
    platformLabel: c.platformLabel,
    platformColor: c.platformColor,
    identifier: c.identifier,
    label: c.displayName || c.identifier,
    deltaDownloads: c.deltaDownloads,
    deltaStars: c.deltaStars,
    newVersion: c.versionChanged ? c.nextVersion : null,
    rankDelta: c.rankDelta && c.rankDelta > 0 ? c.rankDelta : null,
    newRank: c.rankDelta && c.rankDelta > 0 ? c.nextRank : null,
  }));
}

function resolveTargetRoute(highlights: LivePopupHighlight[], changes: TargetChangeItem[]): string {
  const source = highlights.length > 0 ? highlights : changes;
  const slugs = new Set(source.map((item) => item.projectSlug).filter(Boolean));
  if (slugs.size === 1) {
    const only = Array.from(slugs)[0];
    return `/projects/${encodeURIComponent(only)}`;
  }
  return '/';
}

export interface PopupDirective {
  shouldNotify: boolean;
  popup: LivePopupPayload | null;
  eventType: LiveEventType | null;
  severity: LiveEventSeverity;
}

export function evaluatePopupDirective(
  snapshot: LiveSyncSnapshot,
  config: LiveMonitorConfig,
  opts: {
    reason: 'startup' | 'poll' | 'manual';
    nowHour?: number;
    forcePopup?: boolean;
  }
): PopupDirective {
  const highlights = buildHighlights(snapshot.changes);
  const targetRoute = resolveTargetRoute(highlights, snapshot.changes);
  const nowMs = snapshot.timestamp || Date.now();

  const milestoneHit = config.notifyOnMilestone && snapshot.milestonesCrossed.length > 0;
  const downloadRise = config.notifyOnDownloadRise && snapshot.deltaDownloads >= config.minDownloadDelta;
  const starRise = config.notifyOnStarRise && snapshot.deltaStars > 0;
  const versionChanges = snapshot.changes.filter((c) => c.versionChanged);
  const versionHit = config.notifyOnNewVersion && versionChanges.length > 0;
  const rankChanges = snapshot.changes.filter((c) => (c.rankDelta ?? 0) > 0);
  const rankUp = rankChanges.length > 0;

  const daySummaryPiece =
    snapshot.todayDownloads > 0
      ? `今日 +${formatNumber(snapshot.todayDownloads)}`
      : snapshot.latestCompletedDayDownloads > 0
        ? `最新日增 +${formatNumber(snapshot.latestCompletedDayDownloads)}`
        : '今日 +0';

  if (opts.reason === 'startup') {
    const severity: LiveEventSeverity = milestoneHit
      ? 'celebration'
      : snapshot.deltaDownloads > 0 || snapshot.deltaStars > 0
        ? 'positive'
        : 'info';

    const allowPopup = config.startupPopup || Boolean(opts.forcePopup);
    if (!allowPopup) {
      return {
        shouldNotify: false,
        popup: null,
        eventType: 'startup_summary',
        severity,
      };
    }

    const firstMilestone = snapshot.milestonesCrossed[0];
    const kind: LivePopupPayload['kind'] = milestoneHit ? 'milestone' : 'startup';
    const title = milestoneHit
      ? `里程碑突破 · ${
          firstMilestone.metric === 'downloads' ? '累计下载' : 'GitHub Stars'
        } 突破 ${formatCompactNumber(firstMilestone.threshold)}`
      : snapshot.deltaDownloads > 0
        ? `启动同步完成 · 捕获 +${formatNumber(snapshot.deltaDownloads)} 新下载`
        : '启动同步完成 · 数据已实时更新';

    const subtitleParts = [
      `累计 ${formatNumber(snapshot.totalCumulative)}`,
      daySummaryPiece,
    ];
    if (snapshot.deltaDownloads > 0) {
      subtitleParts.push(`本次刷新 +${formatNumber(snapshot.deltaDownloads)}`);
    }
    if (snapshot.failed > 0) {
      subtitleParts.push(`${snapshot.failed} 项待重试`);
    }

    return {
      shouldNotify: true,
      eventType: 'startup_summary',
      severity,
      popup: {
        id: nanoid(),
        kind,
        severity,
        badgeText: milestoneHit ? '里程碑达成' : '启动同步完成',
        title,
        subtitle: subtitleParts.join(' · '),
        totalCumulative: snapshot.totalCumulative,
        todayDownloads: snapshot.todayDownloads,
        latestCompletedDayDownloads: snapshot.latestCompletedDayDownloads,
        latestCompletedDayDate: snapshot.latestCompletedDayDate,
        deltaDownloads: snapshot.deltaDownloads,
        totalStars: snapshot.totalStars,
        deltaStars: snapshot.deltaStars,
        highlights,
        targetRoute,
        durationSec: config.popupDurationSec,
        createdAtMs: nowMs,
      },
    };
  }

  const anySignal = milestoneHit || downloadRise || starRise || versionHit || rankUp;

  if (opts.reason === 'poll' && !anySignal && !opts.forcePopup) {
    return {
      shouldNotify: false,
      popup: null,
      eventType: null,
      severity: 'info',
    };
  }

  // Pick highest-priority event classification
  let eventType: LiveEventType | null = null;
  let kind: LivePopupPayload['kind'] = 'info';
  let severity: LiveEventSeverity = 'info';
  let badgeText = '实时战报';
  let title = '数据刷新完成';

  if (milestoneHit) {
    const topM = snapshot.milestonesCrossed[0];
    eventType = 'milestone_hit';
    kind = 'milestone';
    severity = 'celebration';
    badgeText = '里程碑达成';
    title = `${
      topM.metric === 'downloads' ? '总下载量' : 'GitHub Stars'
    } 突破 ${formatCompactNumber(topM.threshold)}！`;
  } else if (downloadRise || (opts.reason === 'manual' && snapshot.deltaDownloads > 0)) {
    eventType = 'download_rise';
    kind = 'growth';
    severity = 'positive';
    badgeText = '下载量实时上升';
    title = `下载量新增 +${formatNumber(snapshot.deltaDownloads)}`;
  } else if (starRise) {
    eventType = 'star_rise';
    kind = 'growth';
    severity = 'positive';
    badgeText = 'Star 新增';
    title = `GitHub Stars 新增 +${formatNumber(snapshot.deltaStars)}`;
  } else if (versionHit) {
    const v = versionChanges[0];
    eventType = 'new_version';
    kind = 'version';
    severity = 'positive';
    badgeText = '新版本发布';
    title = `${v.projectName} 发布新版本 v${v.nextVersion}`;
  } else if (rankUp) {
    const r = rankChanges[0];
    eventType = 'rank_up';
    kind = 'rank';
    severity = 'positive';
    badgeText = '生态排名上升';
    title = `${r.projectName} 排名升至 #${r.nextRank} (↑${r.rankDelta})`;
  } else if (opts.reason === 'manual') {
    eventType = null;
    kind = 'info';
    severity = 'info';
    badgeText = '同步完成';
    title =
      snapshot.totalTargets > 0
        ? `已刷新 ${snapshot.succeeded}/${snapshot.totalTargets} 个监控目标`
        : '同步完成 · 暂无监控目标';
  } else {
    // Poll with forcePopup=true and 0 change
    eventType = null;
    kind = 'info';
    severity = 'info';
    badgeText = '实时巡检完成';
    title = '监控数据已是最新';
  }

  const subtitleParts = [
    `累计 ${formatNumber(snapshot.totalCumulative)}`,
    daySummaryPiece,
  ];
  if (snapshot.deltaStars > 0 && kind !== 'growth') {
    subtitleParts.push(`★ +${formatNumber(snapshot.deltaStars)}`);
  } else if (highlights[0] && highlights[0].deltaDownloads > 0) {
    subtitleParts.push(`领涨 ${highlights[0].identifier}`);
  }

  const quiet =
    opts.reason === 'poll' &&
    !opts.forcePopup &&
    isWithinQuietHours(
      opts.nowHour ?? new Date().getHours(),
      config.quietHoursEnabled,
      config.quietHoursStart,
      config.quietHoursEnd
    );

  return {
    shouldNotify: !quiet,
    eventType,
    severity,
    popup: {
      id: nanoid(),
      kind,
      severity,
      badgeText,
      title,
      subtitle: subtitleParts.join(' · '),
      totalCumulative: snapshot.totalCumulative,
      todayDownloads: snapshot.todayDownloads,
      latestCompletedDayDownloads: snapshot.latestCompletedDayDownloads,
      latestCompletedDayDate: snapshot.latestCompletedDayDate,
      deltaDownloads: snapshot.deltaDownloads,
      totalStars: snapshot.totalStars,
      deltaStars: snapshot.deltaStars,
      highlights,
      targetRoute,
      durationSec: config.popupDurationSec,
      createdAtMs: nowMs,
    },
  };
}

export function buildSampleTestPopup(
  summary: CurrentLiveSummary,
  config: LiveMonitorConfig
): LivePopupPayload {
  const sampleDelta = 18;
  const sampleStarsDelta = 2;
  return {
    id: `test-${nanoid()}`,
    kind: 'growth',
    severity: 'positive',
    badgeText: '下载量实时上升 · 测试预览',
    title: `测试战报：下载量新增 +${sampleDelta}`,
    subtitle: `累计 ${formatNumber(summary.totalCumulative + sampleDelta)} · 今日 +${formatNumber(
      summary.todayDownloads + sampleDelta
    )}`,
    totalCumulative: summary.totalCumulative + sampleDelta,
    todayDownloads: summary.todayDownloads + sampleDelta,
    latestCompletedDayDownloads: summary.latestCompletedDayDownloads,
    latestCompletedDayDate: summary.latestCompletedDayDate,
    deltaDownloads: sampleDelta,
    totalStars: summary.totalStars + sampleStarsDelta,
    deltaStars: sampleStarsDelta,
    highlights: [
      {
        targetId: 'sample-1',
        projectId: 'sample-proj',
        projectSlug: '',
        projectName: 'PulseDeck Monitor',
        platform: 'vscode',
        platformLabel: 'VS Code',
        platformColor: '#3B82F6',
        identifier: 'pulsedeck.sample-extension',
        label: 'VS Code · 示例扩展实时增量',
        deltaDownloads: 12,
        deltaStars: 0,
        newVersion: null,
        rankDelta: null,
        newRank: null,
      },
      {
        targetId: 'sample-2',
        projectId: 'sample-proj',
        projectSlug: '',
        projectName: 'PulseDeck Monitor',
        platform: 'github_release',
        platformLabel: 'GitHub Releases',
        platformColor: '#10B981',
        identifier: 'pulsedeck/core',
        label: 'GitHub · 仓库下载与 Star 变动',
        deltaDownloads: 6,
        deltaStars: sampleStarsDelta,
        newVersion: null,
        rankDelta: null,
        newRank: null,
      },
    ],
    targetRoute: '/',
    durationSec: config.popupDurationSec,
    createdAtMs: Date.now(),
    isTest: true,
  };
}

export async function computeCurrentLiveSummary(): Promise<CurrentLiveSummary> {
  await ensureSchema();
  const today = utcToday();

  const [allTargets, overview] = await Promise.all([
    db.select().from(targets),
    getOverviewData({ from: utcDaysAgo(6), to: today }),
  ]);

  const countedTargetIds = allTargets
    .filter((t) => t.countsTowardTotal)
    .map((t) => t.id);

  let todayDownloads = 0;
  if (countedTargetIds.length > 0) {
    const todayRows = await db
      .select({
        dailyDownloads: dailyMetrics.dailyDownloads,
        isBaseline: dailyMetrics.isBaseline,
        extraJson: dailyMetrics.extraJson,
      })
      .from(dailyMetrics)
      .where(
        and(
          inArray(dailyMetrics.targetId, countedTargetIds),
          eq(dailyMetrics.metricDate, today)
        )
      );

    for (const row of todayRows) {
      if (!row.isBaseline) {
        todayDownloads += row.dailyDownloads;
      } else if (row.extraJson) {
        try {
          const parsed = JSON.parse(row.extraJson) as { _intradayGain?: number };
          const gain = Number(parsed._intradayGain ?? 0);
          if (Number.isFinite(gain) && gain > 0) {
            todayDownloads += Math.round(gain);
          }
        } catch {
          // ignore malformed extraJson
        }
      }
    }
  }

  let latestSyncedAt: number | null = overview.syncStatus.lastSyncedAt;
  for (const t of allTargets) {
    const ms = t.lastSyncedAt?.getTime() ?? null;
    if (ms && (!latestSyncedAt || ms > latestSyncedAt)) {
      latestSyncedAt = ms;
    }
  }

  return {
    totalCumulative: overview.kpis.totalCumulative,
    todayDownloads,
    latestCompletedDayDownloads: overview.kpis.latestDayDownloads,
    latestCompletedDayDate: overview.kpis.latestDayDate ?? null,
    totalStars: overview.kpis.totalStars,
    lastSyncedAt: latestSyncedAt,
    targetCount: allTargets.filter((t) => t.enabled).length,
  };
}

export async function recordLiveEvent(input: {
  runId?: string | null;
  eventType: LiveEventType;
  severity: LiveEventSeverity;
  projectId?: string | null;
  targetId?: string | null;
  title: string;
  message: string;
  totalCumulative: number;
  todayDownloads: number;
  deltaDownloads: number;
  deltaStars: number;
  details?: LiveEventRecord['details'];
}): Promise<LiveEventRecord> {
  await ensureSchema();
  const id = nanoid();
  const createdAt = new Date();

  await db.insert(liveEvents).values({
    id,
    runId: input.runId ?? null,
    eventType: input.eventType,
    severity: input.severity,
    projectId: input.projectId ?? null,
    targetId: input.targetId ?? null,
    title: input.title,
    message: input.message,
    totalCumulative: input.totalCumulative,
    todayDownloads: input.todayDownloads,
    deltaDownloads: input.deltaDownloads,
    deltaStars: input.deltaStars,
    detailsJson: input.details ? JSON.stringify(input.details) : null,
    isRead: false,
    createdAt,
  });

  // Keep only the newest 200 live events to avoid unbounded SQLite growth
  try {
    const keepRows = await db
      .select({ id: liveEvents.id })
      .from(liveEvents)
      .orderBy(desc(liveEvents.createdAt))
      .limit(200);
    const keepIds = keepRows.map((r) => r.id);
    if (keepIds.length >= 200) {
      await db.delete(liveEvents).where(notInArray(liveEvents.id, keepIds));
    }
  } catch {
    // non-fatal cleanup
  }

  return {
    id,
    runId: input.runId ?? null,
    eventType: input.eventType,
    severity: input.severity,
    projectId: input.projectId ?? null,
    targetId: input.targetId ?? null,
    title: input.title,
    message: input.message,
    totalCumulative: input.totalCumulative,
    todayDownloads: input.todayDownloads,
    deltaDownloads: input.deltaDownloads,
    deltaStars: input.deltaStars,
    details: input.details ?? null,
    isRead: false,
    createdAtMs: createdAt.getTime(),
  };
}

export async function listLiveEvents(limit = 30): Promise<{
  events: LiveEventRecord[];
  unreadCount: number;
}> {
  await ensureSchema();
  const safeLimit = Math.min(100, Math.max(1, limit));

  const [rows, unreadRows] = await Promise.all([
    db
      .select()
      .from(liveEvents)
      .orderBy(desc(liveEvents.createdAt))
      .limit(safeLimit),
    db
      .select({ id: liveEvents.id })
      .from(liveEvents)
      .where(eq(liveEvents.isRead, false)),
  ]);

  const events: LiveEventRecord[] = rows.map((r) => {
    let details: LiveEventRecord['details'] = null;
    if (r.detailsJson) {
      try {
        details = JSON.parse(r.detailsJson) as LiveEventRecord['details'];
      } catch {
        details = null;
      }
    }
    return {
      id: r.id,
      runId: r.runId,
      eventType: r.eventType,
      severity: r.severity,
      projectId: r.projectId,
      targetId: r.targetId,
      title: r.title,
      message: r.message,
      totalCumulative: r.totalCumulative,
      todayDownloads: r.todayDownloads,
      deltaDownloads: r.deltaDownloads,
      deltaStars: r.deltaStars,
      details,
      isRead: r.isRead,
      createdAtMs: r.createdAt.getTime(),
    };
  });

  return {
    events,
    unreadCount: unreadRows.length,
  };
}

export async function markLiveEventsRead(ids?: string[]): Promise<number> {
  await ensureSchema();
  if (ids && ids.length > 0) {
    await db
      .update(liveEvents)
      .set({ isRead: true })
      .where(inArray(liveEvents.id, ids));
  } else {
    await db
      .update(liveEvents)
      .set({ isRead: true })
      .where(eq(liveEvents.isRead, false));
  }

  const remaining = await db
    .select({ id: liveEvents.id })
    .from(liveEvents)
    .where(eq(liveEvents.isRead, false));

  return remaining.length;
}
