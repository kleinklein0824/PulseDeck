import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import {
  dailyMetrics,
  growthAnnotations,
  releaseEvents,
  syncLogs,
  targets,
} from '@/db/schema';
import { addUtcDays, utcDaysAgo } from '@/collectors/delta-engine';
import { computeForecast, computeReleaseImpacts, getOverviewData } from '@/lib/analytics';
import {
  computeChannelIntelligence,
  detectDownloadAnomalies,
} from '@/lib/workbench-engine';

export * from '@/lib/workbench-engine';

export async function getWorkbenchData(projectId?: string, days = 90) {
  await ensureSchema();
  const safeDays = Math.min(365, Math.max(30, days));
  const endDate = utcDaysAgo(1);
  const startDate = addUtcDays(endDate, -(safeDays - 1));

  const overview = await getOverviewData({ projectId, from: utcDaysAgo(29), to: endDate });

  const targetRows = projectId
    ? await db.select().from(targets).where(eq(targets.projectId, projectId))
    : await db.select().from(targets);

  const countedIds = targetRows.filter((t) => t.countsTowardTotal).map((t) => t.id);
  const allIds = targetRows.map((t) => t.id);

  const [metricRows, releaseRows, annotationRows, errorLogRows] = await Promise.all([
    countedIds.length > 0
      ? db
          .select()
          .from(dailyMetrics)
          .where(
            and(
              inArray(dailyMetrics.targetId, countedIds),
              gte(dailyMetrics.metricDate, startDate),
              lte(dailyMetrics.metricDate, endDate)
            )
          )
          .orderBy(asc(dailyMetrics.metricDate))
      : Promise.resolve([]),
    allIds.length > 0
      ? db
          .select()
          .from(releaseEvents)
          .where(
            and(
              inArray(releaseEvents.targetId, allIds),
              gte(releaseEvents.publishedDate, startDate)
            )
          )
          .orderBy(desc(releaseEvents.publishedDate))
      : Promise.resolve([]),
    projectId
      ? db
          .select()
          .from(growthAnnotations)
          .where(
            or(eq(growthAnnotations.projectId, projectId), isNull(growthAnnotations.projectId))
          )
          .orderBy(desc(growthAnnotations.eventDate))
      : db.select().from(growthAnnotations).orderBy(desc(growthAnnotations.eventDate)),
    allIds.length > 0
      ? db
          .select({ startedAt: syncLogs.startedAt })
          .from(syncLogs)
          .where(
            and(
              inArray(syncLogs.targetId, allIds),
              eq(syncLogs.status, 'failed'),
              gte(syncLogs.startedAt, new Date(`${startDate}T00:00:00Z`))
            )
          )
      : Promise.resolve([]),
  ]);

  const dailyTotalByDate = new Map<string, number>();
  for (const m of metricRows) {
    dailyTotalByDate.set(
      m.metricDate,
      (dailyTotalByDate.get(m.metricDate) ?? 0) + m.dailyDownloads
    );
  }

  const dailyTotals = Array.from(dailyTotalByDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, downloads]) => ({ date, downloads }));

  const syncErrorsByDate = new Map<string, number>();
  for (const log of errorLogRows) {
    const d = log.startedAt.toISOString().slice(0, 10);
    syncErrorsByDate.set(d, (syncErrorsByDate.get(d) ?? 0) + 1);
  }

  const targetPlatformMap = new Map(targetRows.map((t) => [t.id, t.platform]));
  const anomalies = detectDownloadAnomalies({
    dailyTotals,
    releases: releaseRows.map((r) => ({
      version: r.version,
      publishedDate: r.publishedDate,
      platform: targetPlatformMap.get(r.targetId) ?? '',
    })),
    annotations: annotationRows.map((a) => ({
      id: a.id,
      eventDate: a.eventDate,
      title: a.title,
      category: a.category,
    })),
    syncErrorsByDate,
  });

  const channelIntelligence = computeChannelIntelligence({
    targets: targetRows.map((t) => ({
      id: t.id,
      platform: t.platform,
      identifier: t.identifier,
      countsTowardTotal: t.countsTowardTotal,
      latestCumulative: t.latestCumulative,
      latestSecondaryCumulative: t.latestSecondaryCumulative,
      latestVersion: t.latestVersion,
    })),
    metrics: metricRows.map((m) => ({
      targetId: m.targetId,
      metricDate: m.metricDate,
      dailyDownloads: m.dailyDownloads,
      extraJson: m.extraJson,
    })),
    totalStars: overview.kpis.totalStars,
    totalCumulative: overview.kpis.totalCumulative,
    endDate,
  });

  const releaseImpacts = computeReleaseImpacts(
    dailyTotalByDate,
    releaseRows.map((r) => ({
      version: r.version,
      tagName: r.tagName,
      publishedDate: r.publishedDate,
      platform: targetPlatformMap.get(r.targetId) ?? '',
      releaseUrl: r.releaseUrl,
    }))
  );
  const positiveLifts = releaseImpacts
    .map((r) => r.liftPct)
    .filter((v): v is number => v !== null && v > 0 && v < 250);
  const historicalReleaseLiftPct =
    positiveLifts.length > 0
      ? Math.round(positiveLifts.reduce((s, v) => s + v, 0) / positiveLifts.length)
      : 22;

  const recent28 = dailyTotals.slice(-28).map((d) => d.downloads);
  const forecast =
    recent28.length >= 3
      ? computeForecast(dailyTotals[dailyTotals.length - 1].date, recent28, 7)
      : null;
  const recent7Avg =
    recent28.length > 0
      ? Math.round(
          recent28.slice(-7).reduce((s, v) => s + v, 0) / Math.min(7, recent28.length)
        )
      : Math.max(0, overview.kpis.dailyAvg);
  const baselineSlope =
    forecast && forecast.values.length >= 2
      ? Number(((forecast.values[forecast.values.length - 1] - forecast.values[0]) / 6).toFixed(2))
      : 0;

  return {
    projects: overview.projects,
    summary: {
      totalCumulative: overview.kpis.totalCumulative,
      totalStars: overview.kpis.totalStars,
      dailyBaseline: recent7Avg,
      baselineSlope,
      nextMilestoneTarget: overview.kpis.downloadMilestone.target,
      historicalReleaseLiftPct,
    },
    anomalies,
    channelIntelligence,
  };
}
