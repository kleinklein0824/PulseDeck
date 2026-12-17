import { nanoid } from 'nanoid';
import { and, asc, desc, eq, lt } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { dailyMetrics, projects, releaseEvents, starSnapshots, syncLogs, targets } from '@/db/schema';
import { evaluateAlerts } from '@/alerts/evaluator';
import { getEffectiveGithubToken } from '@/lib/settings';
import {
  computeCurrentLiveSummary,
  detectCrossedMilestones,
  type LiveSyncSnapshot,
  type TargetChangeItem,
} from '@/lib/live-monitor';
import { computeSnapshotMetrics, utcDaysAgo, utcToday } from './delta-engine';
import { getGitHubRateLimitSnapshot, normalizeGitHubRepoSlug } from './github-client';
import { HttpError } from './http';
import { getAdapter } from './registry';
import { syncRepoStarHistory } from './star-history';
import {
  PLATFORM_COLORS,
  PLATFORM_LABELS,
  type CollectorContext,
  type PlatformType,
  type ReleaseRecord,
} from './types';

export interface SyncOptions {
  projectId?: string;
  targetId?: string;
  backfill?: boolean;
  triggerType?: 'cron' | 'manual' | 'backfill' | 'startup' | 'poll';
  forceCatalogRefresh?: boolean;
  lightweight?: boolean;
}

export interface TargetSyncSummary {
  targetId: string;
  platform: string;
  identifier: string;
  status: 'success' | 'failed';
  recordsUpserted: number;
  durationMs: number;
  error?: string;
}

export interface SyncRunResult {
  runId: string;
  totalTargets: number;
  succeeded: number;
  failed: number;
  alertsTriggered: number;
  results: TargetSyncSummary[];
  skipped?: boolean;
  liveSnapshot?: LiveSyncSnapshot;
}

const globalForSync = globalThis as unknown as {
  __pulsedeckSyncActive?: boolean;
};

export function isSyncInProgress(): boolean {
  return Boolean(globalForSync.__pulsedeckSyncActive);
}

async function upsertReleases(targetId: string, releases: ReleaseRecord[]) {
  for (const rel of releases) {
    if (!rel.version || !rel.publishedDate) continue;
    await db
      .insert(releaseEvents)
      .values({
        id: nanoid(),
        targetId,
        version: rel.version,
        tagName: rel.tagName ?? null,
        publishedDate: rel.publishedDate,
        publishedAt: new Date(rel.publishedAt),
        releaseUrl: rel.releaseUrl ?? null,
        isPrerelease: Boolean(rel.isPrerelease),
        notesSummary: rel.notesSummary ?? null,
      })
      .onConflictDoUpdate({
        target: [releaseEvents.targetId, releaseEvents.version],
        set: {
          tagName: rel.tagName ?? null,
          publishedDate: rel.publishedDate,
          publishedAt: new Date(rel.publishedAt),
          releaseUrl: rel.releaseUrl ?? null,
          isPrerelease: Boolean(rel.isPrerelease),
        },
      });
  }
}

async function recomputeTimeseriesCumulative(targetId: string): Promise<number> {
  const allRows = await db
    .select({
      id: dailyMetrics.id,
      dailyDownloads: dailyMetrics.dailyDownloads,
    })
    .from(dailyMetrics)
    .where(eq(dailyMetrics.targetId, targetId))
    .orderBy(asc(dailyMetrics.metricDate));

  let running = 0;
  for (const row of allRows) {
    running += row.dailyDownloads;
    await db
      .update(dailyMetrics)
      .set({ cumulativeDownloads: running })
      .where(eq(dailyMetrics.id, row.id));
  }
  return running;
}

export async function runSync(options: SyncOptions = {}): Promise<SyncRunResult> {
  await ensureSchema();

  const shouldAcquireLock = !options.targetId;
  if (shouldAcquireLock && globalForSync.__pulsedeckSyncActive) {
    return {
      skipped: true,
      runId: '',
      totalTargets: 0,
      succeeded: 0,
      failed: 0,
      alertsTriggered: 0,
      results: [],
    };
  }

  if (shouldAcquireLock) {
    globalForSync.__pulsedeckSyncActive = true;
  }

  try {
    const runId = nanoid();
    const triggerType = options.triggerType ?? (options.backfill ? 'backfill' : 'manual');
    const isLightweight = Boolean(options.lightweight);

    const conditions = [eq(targets.enabled, true)];
    if (options.targetId) {
      conditions.push(eq(targets.id, options.targetId));
    }
    if (options.projectId) {
      conditions.push(eq(targets.projectId, options.projectId));
    }

    const [beforeSummary, allProjects, targetList] = await Promise.all([
      computeCurrentLiveSummary(),
      db.select().from(projects),
      db
        .select()
        .from(targets)
        .where(and(...conditions)),
    ]);

    const projectById = new Map(allProjects.map((p) => [p.id, p]));
    const preState = new Map(
      targetList.map((t) => [
        t.id,
        {
          prevCumulative: t.latestCumulative,
          prevStars: t.latestStars,
          prevVersion: t.latestVersion,
          prevRank: t.latestMarketRank,
          hadSyncedBefore: Boolean(t.lastSyncedAt && t.lastSyncStatus === 'ok'),
        },
      ])
    );

    const ctx: CollectorContext = {
      githubToken: await getEffectiveGithubToken(),
      forceCatalogRefresh: options.forceCatalogRefresh,
      githubReleasesCache: new Map(),
    };

    const results: TargetSyncSummary[] = [];
    const syncedStarRepos = new Set<string>();

    for (const target of targetList) {
      const startedAt = new Date();
      const t0 = Date.now();
      let upserted = 0;

      try {
        const adapter = getAdapter(target.platform);

        if (adapter.mode === 'timeseries' && adapter.fetchHistoryRange) {
          // npm / npmmirror only settle completed UTC days once per day; skip redundant
          // network calls during rapid lightweight polling within 30 minutes.
          if (
            isLightweight &&
            target.backfillCompleted &&
            target.lastSyncedAt &&
            Date.now() - target.lastSyncedAt.getTime() < 30 * 60 * 1000
          ) {
            results.push({
              targetId: target.id,
              platform: target.platform,
              identifier: target.identifier,
              status: 'success',
              recordsUpserted: 0,
              durationMs: 0,
            });
            continue;
          }

          const meta = await adapter.validateAndFetchMeta(target.identifier, ctx);
          const needBackfill = Boolean(options.backfill) || !target.backfillCompleted;
          // Support up to 5 years of npm/npmmirror history; stop at last completed UTC day (yesterday)
          // so today's unarchived UTC day never renders as a false zero cliff.
          const maxHistoryStart = utcDaysAgo(1825);
          const createdStart =
            meta.createdDate && meta.createdDate > maxHistoryStart
              ? meta.createdDate
              : maxHistoryStart;
          const startDate = needBackfill
            ? createdStart
            : isLightweight
              ? utcDaysAgo(3)
              : utcDaysAgo(8);
          const endDate = utcDaysAgo(1);

          const points = await adapter.fetchHistoryRange(target.identifier, startDate, endDate, ctx);
          const todayStr = utcToday();
          await db
            .delete(dailyMetrics)
            .where(
              and(
                eq(dailyMetrics.targetId, target.id),
                eq(dailyMetrics.metricDate, todayStr),
                eq(dailyMetrics.dailyDownloads, 0)
              )
            );
          for (const pt of points) {
            await db
              .insert(dailyMetrics)
              .values({
                id: nanoid(),
                targetId: target.id,
                metricDate: pt.metricDate,
                dailyDownloads: pt.dailyDownloads,
                secondaryDaily: pt.secondaryDaily ?? 0,
                extraJson: pt.extraJson ? JSON.stringify(pt.extraJson) : null,
                isBaseline: false,
                isInterpolated: false,
                capturedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: [dailyMetrics.targetId, dailyMetrics.metricDate],
                set: {
                  dailyDownloads: pt.dailyDownloads,
                  secondaryDaily: pt.secondaryDaily ?? 0,
                  extraJson: pt.extraJson ? JSON.stringify(pt.extraJson) : null,
                  capturedAt: new Date(),
                },
              });
            upserted++;
          }

          if (
            adapter.fetchReleases &&
            (!isLightweight || (meta.latestVersion && meta.latestVersion !== target.latestVersion))
          ) {
            const releases = await adapter.fetchReleases(target.identifier, ctx);
            await upsertReleases(target.id, releases);
          }

          const totalCum = await recomputeTimeseriesCumulative(target.id);

          await db
            .update(targets)
            .set({
              latestVersion: meta.latestVersion ?? target.latestVersion,
              latestCumulative: totalCum,
              externalUrl: meta.externalUrl ?? target.externalUrl,
              iconUrl: meta.iconUrl ?? target.iconUrl,
              backfillCompleted: true,
              lastSyncedAt: new Date(),
              lastSyncStatus: 'ok',
              lastSyncError: null,
              updatedAt: new Date(),
            })
            .where(eq(targets.id, target.id));
        } else if (adapter.fetchDailySnapshot) {
          const reading = await adapter.fetchDailySnapshot(target.identifier, ctx);

          const [prevRow] = await db
            .select({
              metricDate: dailyMetrics.metricDate,
              cumulativeDownloads: dailyMetrics.cumulativeDownloads,
              secondaryCumulative: dailyMetrics.secondaryCumulative,
            })
            .from(dailyMetrics)
            .where(
              and(
                eq(dailyMetrics.targetId, target.id),
                lt(dailyMetrics.metricDate, reading.metricDate)
              )
            )
            .orderBy(desc(dailyMetrics.metricDate))
            .limit(1);

          const prevSnap = prevRow
            ? {
                metricDate: prevRow.metricDate,
                cumulativeDownloads: prevRow.cumulativeDownloads ?? 0,
                secondaryCumulative: prevRow.secondaryCumulative ?? 0,
              }
            : null;

          // Track Day-1 intraday baseline inside extraJson so Day-1 intraday gains
          // show in live popups without breaking historical baseline semantics.
          if (prevSnap === null && adapter.mode !== 'metadata_snapshot') {
            const [existingTodayRow] = await db
              .select({
                cumulativeDownloads: dailyMetrics.cumulativeDownloads,
                extraJson: dailyMetrics.extraJson,
              })
              .from(dailyMetrics)
              .where(
                and(
                  eq(dailyMetrics.targetId, target.id),
                  eq(dailyMetrics.metricDate, reading.metricDate)
                )
              )
              .limit(1);

            let dayStartCumulative =
              existingTodayRow?.cumulativeDownloads ?? reading.cumulativeDownloads;
            if (existingTodayRow?.extraJson) {
              try {
                const parsedExtra = JSON.parse(existingTodayRow.extraJson) as {
                  _dayStartCumulative?: number;
                };
                if (
                  typeof parsedExtra._dayStartCumulative === 'number' &&
                  Number.isFinite(parsedExtra._dayStartCumulative)
                ) {
                  dayStartCumulative = parsedExtra._dayStartCumulative;
                }
              } catch {
                // ignore malformed JSON
              }
            }

            const intradayGain = Math.max(0, reading.cumulativeDownloads - dayStartCumulative);
            reading.extraJson = {
              ...(reading.extraJson ?? {}),
              _dayStartCumulative: dayStartCumulative,
              _intradayGain: intradayGain,
            };
          }

          // Metadata-only snapshot (dsh_market) stores latest 30d figure directly with daily=0
          const computedRows =
            adapter.mode === 'metadata_snapshot'
              ? [
                  {
                    metricDate: reading.metricDate,
                    dailyDownloads: 0,
                    cumulativeDownloads: reading.cumulativeDownloads,
                    secondaryDaily: 0,
                    secondaryCumulative: reading.secondaryCumulative ?? 0,
                    isBaseline: !prevSnap,
                    isInterpolated: false,
                    rawDelta: null,
                    anomalyFlag: null,
                  },
                ]
              : computeSnapshotMetrics(
                  prevSnap,
                  reading.metricDate,
                  reading.cumulativeDownloads,
                  reading.secondaryCumulative ?? 0
                );

          for (const row of computedRows) {
            const isTodayRow = row.metricDate === reading.metricDate;
            await db
              .insert(dailyMetrics)
              .values({
                id: nanoid(),
                targetId: target.id,
                metricDate: row.metricDate,
                dailyDownloads: row.dailyDownloads,
                cumulativeDownloads: row.cumulativeDownloads,
                secondaryDaily: row.secondaryDaily,
                secondaryCumulative: row.secondaryCumulative,
                ratingAvg: isTodayRow ? (reading.ratingAvg ?? null) : null,
                ratingCount: isTodayRow ? (reading.ratingCount ?? null) : null,
                stars: isTodayRow ? (reading.stars ?? null) : null,
                forks: isTodayRow ? (reading.forks ?? null) : null,
                marketRank: isTodayRow ? (reading.marketRank ?? null) : null,
                extraJson: isTodayRow && reading.extraJson ? JSON.stringify(reading.extraJson) : null,
                isBaseline: row.isBaseline,
                isInterpolated: row.isInterpolated,
                rawDelta: row.rawDelta,
                anomalyFlag: row.anomalyFlag,
                capturedAt: new Date(),
              })
              .onConflictDoUpdate({
                target: [dailyMetrics.targetId, dailyMetrics.metricDate],
                set: {
                  dailyDownloads: row.dailyDownloads,
                  cumulativeDownloads: row.cumulativeDownloads,
                  secondaryDaily: row.secondaryDaily,
                  secondaryCumulative: row.secondaryCumulative,
                  ratingAvg: isTodayRow ? (reading.ratingAvg ?? null) : undefined,
                  ratingCount: isTodayRow ? (reading.ratingCount ?? null) : undefined,
                  stars: isTodayRow ? (reading.stars ?? null) : undefined,
                  forks: isTodayRow ? (reading.forks ?? null) : undefined,
                  marketRank: isTodayRow ? (reading.marketRank ?? null) : undefined,
                  extraJson:
                    isTodayRow && reading.extraJson ? JSON.stringify(reading.extraJson) : undefined,
                  isBaseline: row.isBaseline,
                  isInterpolated: row.isInterpolated,
                  rawDelta: row.rawDelta,
                  anomalyFlag: row.anomalyFlag,
                  capturedAt: new Date(),
                },
              });
            upserted++;
          }

          if (
            adapter.fetchReleases &&
            (!isLightweight ||
              (reading.latestVersion && reading.latestVersion !== target.latestVersion))
          ) {
            const releases = await adapter.fetchReleases(target.identifier, ctx);
            await upsertReleases(target.id, releases);
          }

          await db
            .update(targets)
            .set({
              latestVersion: reading.latestVersion ?? target.latestVersion,
              latestCumulative: reading.cumulativeDownloads,
              latestSecondaryCumulative: reading.secondaryCumulative ?? 0,
              latestRatingAvg: reading.ratingAvg ?? target.latestRatingAvg,
              latestRatingCount: reading.ratingCount ?? target.latestRatingCount,
              latestStars: reading.stars ?? target.latestStars,
              latestMarketRank: reading.marketRank ?? target.latestMarketRank,
              iconUrl: reading.iconUrl ?? target.iconUrl,
              externalUrl: reading.externalUrl ?? target.externalUrl,
              backfillCompleted: true,
              lastSyncedAt: new Date(),
              lastSyncStatus: 'ok',
              lastSyncError: null,
              updatedAt: new Date(),
            })
            .where(eq(targets.id, target.id));

          if (target.platform === 'github_release') {
            if (isLightweight && typeof reading.stars === 'number') {
              try {
                const repoKey = normalizeGitHubRepoSlug(target.identifier).toLowerCase();
                const today = utcToday();
                const extra = (reading.extraJson ?? {}) as {
                  watchers?: number | null;
                  openIssues?: number | null;
                };
                await db
                  .insert(starSnapshots)
                  .values({
                    id: nanoid(),
                    repoSlug: repoKey,
                    metricDate: today,
                    stars: reading.stars,
                    forks: reading.forks ?? null,
                    openIssues: extra.openIssues ?? null,
                    watchers: extra.watchers ?? null,
                    source: 'github_api',
                    isSampled: false,
                    capturedAt: new Date(),
                  })
                  .onConflictDoUpdate({
                    target: [starSnapshots.repoSlug, starSnapshots.metricDate],
                    set: {
                      stars: reading.stars,
                      forks: reading.forks ?? null,
                      openIssues: extra.openIssues ?? null,
                      watchers: extra.watchers ?? null,
                      source: 'github_api',
                      isSampled: false,
                      capturedAt: new Date(),
                    },
                  });
                syncedStarRepos.add(repoKey);
              } catch {
                // non-fatal
              }
            } else {
              try {
                const starRes = await syncRepoStarHistory(target.identifier, ctx);
                syncedStarRepos.add(starRes.repoSlug);
              } catch {
                // non-fatal if rate-limited
              }
            }
          }
        }

        const durationMs = Date.now() - t0;
        await db.insert(syncLogs).values({
          id: nanoid(),
          runId,
          triggerType,
          targetId: target.id,
          platform: target.platform,
          status: 'success',
          httpStatus: 200,
          recordsUpserted: upserted,
          durationMs,
          startedAt,
          finishedAt: new Date(),
        });

        results.push({
          targetId: target.id,
          platform: target.platform,
          identifier: target.identifier,
          status: 'success',
          recordsUpserted: upserted,
          durationMs,
        });
      } catch (err) {
        const durationMs = Date.now() - t0;
        const errMsg = err instanceof Error ? err.message : String(err);
        const httpStatus = err instanceof HttpError ? err.status : null;

        await db
          .update(targets)
          .set({
            lastSyncedAt: new Date(),
            lastSyncStatus: 'error',
            lastSyncError: errMsg.slice(0, 500),
            updatedAt: new Date(),
          })
          .where(eq(targets.id, target.id));

        await db.insert(syncLogs).values({
          id: nanoid(),
          runId,
          triggerType,
          targetId: target.id,
          platform: target.platform,
          status: 'failed',
          httpStatus,
          recordsUpserted: upserted,
          durationMs,
          errorCode: httpStatus ? `HTTP_${httpStatus}` : 'SYNC_ERROR',
          errorMessage: errMsg.slice(0, 500),
          startedAt,
          finishedAt: new Date(),
        });

        results.push({
          targetId: target.id,
          platform: target.platform,
          identifier: target.identifier,
          status: 'failed',
          recordsUpserted: upserted,
          durationMs,
          error: errMsg,
        });
      }
    }

    // Also ensure every project with a GitHub repoUrl has authoritative star_snapshots synced
    const projectList = options.projectId
      ? allProjects.filter((p) => p.id === options.projectId)
      : allProjects;

    for (const proj of projectList) {
      if (!proj.repoUrl || !proj.repoUrl.includes('github.com/')) continue;
      const rateSnap = getGitHubRateLimitSnapshot();
      if (isLightweight && rateSnap && !rateSnap.authenticated && rateSnap.remaining <= 10) {
        continue;
      }
      try {
        const slug = normalizeGitHubRepoSlug(proj.repoUrl).toLowerCase();
        if (!syncedStarRepos.has(slug)) {
          await syncRepoStarHistory(slug, ctx);
          syncedStarRepos.add(slug);
        }
      } catch {
        // non-fatal if rate limited
      }
    }

    let alertsTriggered = 0;
    try {
      alertsTriggered = await evaluateAlerts();
    } catch (err) {
      console.error('Alert evaluation failed (non-fatal):', err);
    }

    const succeeded = results.filter((r) => r.status === 'success').length;
    const failed = results.length - succeeded;

    // Compute per-target & aggregate real-time deltas
    const [updatedTargets, afterSummary] = await Promise.all([
      db
        .select()
        .from(targets)
        .where(and(...conditions)),
      computeCurrentLiveSummary(),
    ]);
    const updatedTargetById = new Map(updatedTargets.map((t) => [t.id, t]));
    const changes: TargetChangeItem[] = [];

    for (const res of results) {
      if (res.status !== 'success') continue;
      const pre = preState.get(res.targetId);
      const updated = updatedTargetById.get(res.targetId);
      if (!pre || !updated || !pre.hadSyncedBefore) continue;

      const deltaDownloads = Math.max(0, updated.latestCumulative - pre.prevCumulative);
      const deltaStars =
        pre.prevStars !== null && updated.latestStars !== null
          ? Math.max(0, updated.latestStars - pre.prevStars)
          : 0;
      const versionChanged = Boolean(
        updated.latestVersion &&
          pre.prevVersion &&
          updated.latestVersion !== pre.prevVersion
      );
      const rankDelta =
        pre.prevRank !== null &&
        updated.latestMarketRank !== null &&
        updated.latestMarketRank < pre.prevRank
          ? pre.prevRank - updated.latestMarketRank
          : null;

      if (
        deltaDownloads > 0 ||
        deltaStars > 0 ||
        versionChanged ||
        (rankDelta !== null && rankDelta > 0)
      ) {
        const proj = projectById.get(updated.projectId);
        const plat = updated.platform as PlatformType;
        changes.push({
          targetId: updated.id,
          projectId: updated.projectId,
          projectSlug: proj?.slug ?? '',
          projectName: proj?.name ?? '',
          platform: updated.platform,
          platformLabel: PLATFORM_LABELS[plat] ?? updated.platform,
          platformColor: PLATFORM_COLORS[plat] ?? '#71717A',
          identifier: updated.identifier,
          displayName: updated.displayName,
          countsTowardTotal: updated.countsTowardTotal,
          prevCumulative: pre.prevCumulative,
          nextCumulative: updated.latestCumulative,
          deltaDownloads,
          prevStars: pre.prevStars,
          nextStars: updated.latestStars,
          deltaStars,
          prevVersion: pre.prevVersion,
          nextVersion: updated.latestVersion,
          versionChanged,
          prevRank: pre.prevRank,
          nextRank: updated.latestMarketRank,
          rankDelta,
        });
      }
    }

    const totalDeltaDownloads = changes
      .filter((c) => c.countsTowardTotal)
      .reduce((sum, c) => sum + c.deltaDownloads, 0);
    const totalDeltaStars = Math.max(0, afterSummary.totalStars - beforeSummary.totalStars);
    const milestonesCrossed = [
      ...detectCrossedMilestones(
        beforeSummary.totalCumulative,
        afterSummary.totalCumulative,
        'downloads'
      ),
      ...detectCrossedMilestones(beforeSummary.totalStars, afterSummary.totalStars, 'stars'),
    ];

    const liveSnapshot: LiveSyncSnapshot = {
      ...afterSummary,
      runId,
      succeeded,
      failed,
      totalTargets: results.length,
      deltaDownloads: totalDeltaDownloads,
      deltaStars: totalDeltaStars,
      changes,
      milestonesCrossed,
      timestamp: Date.now(),
    };

    return {
      runId,
      totalTargets: results.length,
      succeeded,
      failed,
      alertsTriggered,
      results,
      liveSnapshot,
    };
  } finally {
    if (shouldAcquireLock) {
      globalForSync.__pulsedeckSyncActive = false;
    }
  }
}
