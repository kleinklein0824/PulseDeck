import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import {
  dailyMetrics,
  growthAnnotations,
  projects,
  releaseEvents,
  starSnapshots,
  syncLogs,
  targets,
} from '@/db/schema';
import { addUtcDays, diffUtcDays, utcDaysAgo, utcToday } from '@/collectors/delta-engine';
import { normalizeGitHubRepoSlug } from '@/collectors/github-client';
import { PLATFORM_COLORS, PLATFORM_LABELS, type PlatformType } from '@/collectors/types';
import {
  computeCompositeInfluenceScore,
  inferProjectObjectType,
  sortRankedProjects,
  type RankedProjectItem,
} from '@/lib/project-ranking';

export type Granularity = 'day' | 'week' | 'month';
export type VscodeMode = 'installs' | 'total';

export function computePctChange(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? null : 0;
  }
  return Number((((current - previous) / previous) * 100).toFixed(1));
}

export function computeSMA(values: number[], window = 7): Array<number | null> {
  if (values.length === 0) return [];
  const out: Array<number | null> = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= window) {
      sum -= values[i - window];
    }
    if (i >= window - 1) {
      out.push(Math.round(sum / window));
    } else {
      out.push(Math.round(sum / (i + 1)));
    }
  }
  return out;
}

export interface RepoStarInput {
  repoSlug: string;
  stars: number;
  source: 'github_api' | 'dsh_catalog';
}

/**
 * Deduplicates Star counts across multiple channels referencing the same GitHub repository
 * (preferring authoritative `github_api` over `dsh_catalog`), then sums across unique repos.
 */
export function deduplicateAndSumRepoStars(entries: RepoStarInput[]): {
  totalStars: number;
  source: 'github_api' | 'dsh_catalog' | 'none';
  byRepo: Map<string, RepoStarInput>;
} {
  const byRepo = new Map<string, RepoStarInput>();
  for (const e of entries) {
    const key = e.repoSlug.trim().toLowerCase();
    if (!key) continue;
    const prev = byRepo.get(key);
    if (!prev || (prev.source === 'dsh_catalog' && e.source === 'github_api')) {
      byRepo.set(key, { repoSlug: key, stars: e.stars, source: e.source });
    }
  }
  let totalStars = 0;
  let hasApi = false;
  let hasCatalog = false;
  for (const item of byRepo.values()) {
    totalStars += item.stars;
    if (item.source === 'github_api') hasApi = true;
    else hasCatalog = true;
  }
  return {
    totalStars,
    source: hasApi ? 'github_api' : hasCatalog ? 'dsh_catalog' : 'none',
    byRepo,
  };
}

export interface MilestoneProjection {
  current: number;
  target: number;
  progressPct: number;
  etaDays: number | null;
}

const MILESTONE_STEPS = [
  100, 500, 1_000, 2_500, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000,
  500_000, 1_000_000, 2_500_000, 5_000_000, 10_000_000, 25_000_000, 50_000_000,
  100_000_000, 500_000_000, 1_000_000_000, 10_000_000_000,
];

export function computeNextMilestone(
  current: number,
  dailyVelocity: number
): MilestoneProjection {
  const safeCur = Math.max(0, Math.round(current));
  let target = MILESTONE_STEPS.find((m) => m > safeCur);
  if (!target) {
    const exp = Math.pow(10, Math.floor(Math.log10(Math.max(1, safeCur))));
    target = Math.ceil((safeCur + 1) / exp) * exp;
  }
  const progressPct = Number(Math.min(99.9, (safeCur / target) * 100).toFixed(1));
  const remaining = Math.max(0, target - safeCur);
  const etaDays =
    dailyVelocity > 0.05 ? Math.max(1, Math.ceil(remaining / dailyVelocity)) : null;

  return { current: safeCur, target, progressPct, etaDays };
}

export interface ForecastSeries {
  dates: string[];
  values: number[];
  upper: number[];
  lower: number[];
}

/**
 * Generates a horizon-day linear trend projection from recent daily values with a damped slope.
 */
export function computeForecast(
  lastDate: string,
  recentValues: number[],
  horizon = 14
): ForecastSeries {
  if (!lastDate || recentValues.length < 3) {
    return { dates: [], values: [], upper: [], lower: [] };
  }
  const sample = recentValues.slice(-28);
  const n = sample.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += sample[i];
    sumXY += i * sample[i];
    sumXX += i * i;
  }
  const denom = n * sumXX - sumX * sumX;
  const rawSlope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const meanY = sumY / n;
  // Damp slope so single spikes don't explode exponentially
  const maxSlope = Math.max(1, meanY * 0.08);
  const slope = Math.max(-maxSlope, Math.min(maxSlope, rawSlope * 0.65));
  const baseVal = sample.slice(-7).reduce((a, b) => a + b, 0) / Math.min(7, n);

  const variance =
    sample.reduce((acc, v) => acc + Math.pow(v - meanY, 2), 0) / Math.max(1, n);
  const stdDev = Math.sqrt(variance);

  const dates: string[] = [];
  const values: number[] = [];
  const upper: number[] = [];
  const lower: number[] = [];

  for (let step = 1; step <= horizon; step++) {
    dates.push(addUtcDays(lastDate, step));
    const pred = Math.max(0, Math.round(baseVal + slope * step));
    const band = Math.round(stdDev * 0.65 * Math.sqrt(step / 7));
    values.push(pred);
    upper.push(pred + band);
    lower.push(Math.max(0, pred - band));
  }

  return { dates, values, upper, lower };
}

export function getBucketKey(dateStr: string, granularity: Granularity): string {
  if (granularity === 'day') return dateStr;
  if (granularity === 'month') return dateStr.slice(0, 7);
  // ISO week Monday start (UTC)
  const d = new Date(`${dateStr}T00:00:00Z`);
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  const offset = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

export interface ReleaseImpactItem {
  version: string;
  tagName: string | null;
  publishedDate: string;
  platform: string;
  releaseUrl: string | null;
  before7dAvg: number;
  after7dAvg: number;
  liftPct: number | null;
}

export function computeReleaseImpacts(
  dailyTotalsByDate: Map<string, number>,
  releases: Array<{
    version: string;
    tagName: string | null;
    publishedDate: string;
    platform: string;
    releaseUrl: string | null;
  }>
): ReleaseImpactItem[] {
  const seen = new Set<string>();
  const out: ReleaseImpactItem[] = [];

  for (const rel of releases) {
    const key = `${rel.publishedDate}:${rel.version}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let beforeSum = 0;
    let beforeDays = 0;
    for (let i = 1; i <= 7; i++) {
      const d = addUtcDays(rel.publishedDate, -i);
      if (dailyTotalsByDate.has(d)) {
        beforeSum += dailyTotalsByDate.get(d)!;
        beforeDays++;
      }
    }

    let afterSum = 0;
    let afterDays = 0;
    for (let i = 0; i < 7; i++) {
      const d = addUtcDays(rel.publishedDate, i);
      if (dailyTotalsByDate.has(d)) {
        afterSum += dailyTotalsByDate.get(d)!;
        afterDays++;
      }
    }

    const beforeAvg = beforeDays > 0 ? Math.round(beforeSum / beforeDays) : 0;
    const afterAvg = afterDays > 0 ? Math.round(afterSum / afterDays) : 0;
    out.push({
      version: rel.version,
      tagName: rel.tagName,
      publishedDate: rel.publishedDate,
      platform: rel.platform,
      releaseUrl: rel.releaseUrl,
      before7dAvg: beforeAvg,
      after7dAvg: afterAvg,
      liftPct: computePctChange(afterAvg, beforeAvg),
    });
  }

  return out;
}

export interface VersionBreakdownResult {
  dates: string[];
  versions: string[];
  series: Array<{ version: string; values: number[] }>;
}

export function aggregateVersionBreakdown(
  rows: Array<{ metricDate: string; extraJson: string | null }>
): VersionBreakdownResult {
  const dayMap = new Map<string, Record<string, number>>();
  const versionTotals = new Map<string, number>();

  for (const r of rows) {
    if (!r.extraJson) continue;
    try {
      const parsed = JSON.parse(r.extraJson) as { versions?: Record<string, number> };
      if (!parsed.versions) continue;
      const existing = dayMap.get(r.metricDate) ?? {};
      for (const [ver, cnt] of Object.entries(parsed.versions)) {
        existing[ver] = (existing[ver] ?? 0) + cnt;
        versionTotals.set(ver, (versionTotals.get(ver) ?? 0) + cnt);
      }
      dayMap.set(r.metricDate, existing);
    } catch {
      // ignore malformed JSON
    }
  }

  const dates = Array.from(dayMap.keys()).sort();
  const topVersions = Array.from(versionTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([v]) => v);

  const series = topVersions.map((ver) => ({
    version: ver,
    values: dates.map((d) => dayMap.get(d)?.[ver] ?? 0),
  }));

  return { dates, versions: topVersions, series };
}

export interface OverviewQueryParams {
  projectId?: string;
  projectSlug?: string;
  from?: string;
  to?: string;
  vscodeMode?: VscodeMode;
}

export async function getOverviewData(params: OverviewQueryParams = {}) {
  await ensureSchema();
  const to = params.to || utcToday();
  const from = params.from || utcDaysAgo(29);
  const vscodeMode: VscodeMode = params.vscodeMode === 'total' ? 'total' : 'installs';

  const allProjects = await db.select().from(projects).orderBy(asc(projects.sortOrder), asc(projects.name));
  const selectedProject = params.projectId
    ? allProjects.find((p) => p.id === params.projectId)
    : params.projectSlug
      ? allProjects.find((p) => p.slug === params.projectSlug)
      : undefined;

  const allTargets = await db.select().from(targets);
  const targetRows = selectedProject
    ? allTargets.filter((t) => t.projectId === selectedProject.id)
    : allTargets;

  const targetIds = targetRows.map((t) => t.id);

  const rangeDays = Math.max(1, diffUtcDays(from, to) + 1);
  const prevTo = addUtcDays(from, -1);
  const prevFrom = addUtcDays(prevTo, -(rangeDays - 1));
  const earliestNeeded = prevFrom < utcDaysAgo(35) ? prevFrom : utcDaysAgo(35);

  const metricRows =
    targetIds.length > 0
      ? await db
          .select()
          .from(dailyMetrics)
          .where(
            and(
              inArray(dailyMetrics.targetId, targetIds),
              gte(dailyMetrics.metricDate, earliestNeeded),
              lte(dailyMetrics.metricDate, to)
            )
          )
          .orderBy(asc(dailyMetrics.metricDate))
      : [];

  const targetById = new Map(targetRows.map((t) => [t.id, t]));
  const projectById = new Map(allProjects.map((p) => [p.id, p]));

  const rowValue = (m: typeof dailyMetrics.$inferSelect, t: typeof targets.$inferSelect) => {
    if (!t.countsTowardTotal) return 0;
    if (t.platform === 'vscode' && vscodeMode === 'total') {
      return m.dailyDownloads + m.secondaryDaily;
    }
    return m.dailyDownloads;
  };

  let periodDownloads = 0;
  let prevPeriodDownloads = 0;
  let last7dDownloads = 0;
  let prev7dDownloads = 0;
  let last30dDownloads = 0;

  const d7Start = addUtcDays(to, -6);
  const prev7Start = addUtcDays(d7Start, -7);
  const prev7End = addUtcDays(d7Start, -1);
  const d30Start = addUtcDays(to, -29);

  const channelPeriodMap = new Map<string, { downloads: number; last7d: number; prev7d: number; cumulative: number }>();
  const targetStatsMap = new Map<
    string,
    {
      periodDownloads: number;
      last7d: number;
      sparkline: Map<string, number>;
      latestDayDownloads: number;
      latestDayDate: string | null;
      latestExtra: Record<string, unknown> | null;
    }
  >();

  const dailyTotalByDate = new Map<string, number>();

  for (const m of metricRows) {
    const t = targetById.get(m.targetId);
    if (!t) continue;

    // Collect latest extraJson even for non-counted dsh_market targets
    const ts = targetStatsMap.get(t.id) ?? {
      periodDownloads: 0,
      last7d: 0,
      sparkline: new Map<string, number>(),
      latestDayDownloads: 0,
      latestDayDate: null,
      latestExtra: null,
    };
    if (m.extraJson) {
      try {
        ts.latestExtra = JSON.parse(m.extraJson) as Record<string, unknown>;
      } catch {
        // ignore
      }
    }

    const val = rowValue(m, t);
    if (t.countsTowardTotal) {
      if (m.metricDate >= from && m.metricDate <= to) {
        periodDownloads += val;
        ts.periodDownloads += val;
        dailyTotalByDate.set(m.metricDate, (dailyTotalByDate.get(m.metricDate) ?? 0) + val);

        const ch = channelPeriodMap.get(t.platform) ?? {
          downloads: 0,
          last7d: 0,
          prev7d: 0,
          cumulative: 0,
        };
        ch.downloads += val;
        channelPeriodMap.set(t.platform, ch);
      }

      if (m.metricDate >= prevFrom && m.metricDate <= prevTo) {
        prevPeriodDownloads += val;
      }

      if (m.metricDate >= d7Start && m.metricDate <= to) {
        last7dDownloads += val;
        ts.last7d += val;
        ts.sparkline.set(m.metricDate, (ts.sparkline.get(m.metricDate) ?? 0) + val);

        const ch = channelPeriodMap.get(t.platform) ?? {
          downloads: 0,
          last7d: 0,
          prev7d: 0,
          cumulative: 0,
        };
        ch.last7d += val;
        channelPeriodMap.set(t.platform, ch);
      }

      if (m.metricDate >= prev7Start && m.metricDate <= prev7End) {
        prev7dDownloads += val;
        const ch = channelPeriodMap.get(t.platform) ?? {
          downloads: 0,
          last7d: 0,
          prev7d: 0,
          cumulative: 0,
        };
        ch.prev7d += val;
        channelPeriodMap.set(t.platform, ch);
      }

      if (m.metricDate >= d30Start && m.metricDate <= to) {
        last30dDownloads += val;
      }

      if (!ts.latestDayDate || m.metricDate > ts.latestDayDate) {
        ts.latestDayDate = m.metricDate;
        ts.latestDayDownloads = val;
      }
    }

    targetStatsMap.set(t.id, ts);
  }

  let totalCumulative = 0;
  let bestMarketRank: number | null = null;
  let weightedRatingSum = 0;
  let totalRatingCount = 0;
  let dshAuditInfo: Record<string, unknown> | null = null;

  for (const t of targetRows) {
    if (t.countsTowardTotal) {
      const cum =
        t.platform === 'vscode' && vscodeMode === 'total'
          ? t.latestCumulative + t.latestSecondaryCumulative
          : t.latestCumulative;
      totalCumulative += cum;
      const ch = channelPeriodMap.get(t.platform) ?? {
        downloads: 0,
        last7d: 0,
        prev7d: 0,
        cumulative: 0,
      };
      ch.cumulative += cum;
      channelPeriodMap.set(t.platform, ch);
    }
    if (t.platform === 'dsh_market') {
      if (t.latestMarketRank !== null && (bestMarketRank === null || t.latestMarketRank < bestMarketRank)) {
        bestMarketRank = t.latestMarketRank;
      }
      const ts = targetStatsMap.get(t.id);
      if (ts?.latestExtra) {
        dshAuditInfo = ts.latestExtra;
      }
    }
    if (t.latestRatingAvg !== null && t.latestRatingCount) {
      weightedRatingSum += t.latestRatingAvg * t.latestRatingCount;
      totalRatingCount += t.latestRatingCount;
    }
  }

  // Authoritative deduplicated GitHub Stars & 7d Star velocity (fetch across all projects once, reuse for scoped KPIs & global rankings)
  const starInputs: RepoStarInput[] = [];
  const scopedProjects = selectedProject ? [selectedProject] : allProjects;
  const scopedRepoSlugs = new Set<string>();
  const allProjectRepoSlugs = new Set<string>();
  const repoSlugsByProjectId = new Map<string, Set<string>>();

  const addRepoSlugForProject = (projectId: string, rawSlug: string) => {
    const lower = rawSlug.toLowerCase();
    allProjectRepoSlugs.add(lower);
    const set = repoSlugsByProjectId.get(projectId) ?? new Set<string>();
    set.add(lower);
    repoSlugsByProjectId.set(projectId, set);
  };

  for (const p of allProjects) {
    if (p.repoUrl?.includes('github.com/')) {
      try {
        const slug = normalizeGitHubRepoSlug(p.repoUrl).toLowerCase();
        addRepoSlugForProject(p.id, slug);
        if (!selectedProject || p.id === selectedProject.id) {
          scopedRepoSlugs.add(slug);
        }
      } catch {
        // ignore
      }
    }
  }
  for (const t of allTargets) {
    if (
      (t.platform === 'github_release' || t.platform === 'dsh_market') &&
      t.identifier.includes('/')
    ) {
      addRepoSlugForProject(t.projectId, t.identifier);
    }
  }
  for (const t of targetRows) {
    if (t.platform === 'github_release' || t.platform === 'dsh_market') {
      if (t.identifier.includes('/')) {
        scopedRepoSlugs.add(t.identifier.toLowerCase());
      }
      if (t.latestStars !== null) {
        starInputs.push({
          repoSlug: t.identifier.toLowerCase(),
          stars: t.latestStars,
          source: t.platform === 'github_release' ? 'github_api' : 'dsh_catalog',
        });
      }
    }
  }

  const allProjectStarRows =
    allProjectRepoSlugs.size > 0
      ? await db
          .select()
          .from(starSnapshots)
          .where(inArray(starSnapshots.repoSlug, Array.from(allProjectRepoSlugs)))
          .orderBy(asc(starSnapshots.metricDate))
      : [];

  const allStarRows = allProjectStarRows.filter((r) => scopedRepoSlugs.has(r.repoSlug));
  void scopedProjects;

  let totalForks = 0;
  let totalWatchers = 0;
  let starsGrowth7d = 0;
  const d7AgoDate = utcDaysAgo(7);
  const starRowsByRepo = new Map<string, Array<typeof starSnapshots.$inferSelect>>();
  for (const row of allStarRows) {
    const list = starRowsByRepo.get(row.repoSlug) ?? [];
    list.push(row);
    starRowsByRepo.set(row.repoSlug, list);
  }

  for (const [slug, rows] of starRowsByRepo.entries()) {
    const latest = rows[rows.length - 1];
    if (latest) {
      starInputs.push({
        repoSlug: slug,
        stars: latest.stars,
        source: latest.source === 'dsh_catalog' ? 'dsh_catalog' : 'github_api',
      });
      totalForks += latest.forks ?? 0;
      totalWatchers += latest.watchers ?? 0;

      const baseline =
        [...rows].reverse().find((r) => r.metricDate <= d7AgoDate) ?? rows[0];
      if (baseline && baseline.metricDate < latest.metricDate) {
        const spanDays = Math.max(1, diffUtcDays(baseline.metricDate, latest.metricDate));
        const normalized7d = Math.round(((latest.stars - baseline.stars) / spanDays) * 7);
        starsGrowth7d += normalized7d;
      }
    }
  }

  const starSummary = deduplicateAndSumRepoStars(starInputs);
  const totalStars = starSummary.totalStars;
  const downloadsPerStar =
    totalStars > 0 ? Math.round(totalCumulative / totalStars) : null;

  // Aligned latest completed UTC day across counted channels (avoids incomplete today-zero cliff)
  const completedDates = Array.from(dailyTotalByDate.entries())
    .filter(([, v]) => v > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));
  const latestDayEntry = completedDates[completedDates.length - 1];
  const latestDayDate = latestDayEntry?.[0] ?? utcDaysAgo(1);
  const latestDayTotal = latestDayEntry?.[1] ?? 0;

  const downloadMilestone = computeNextMilestone(
    totalCumulative,
    last7dDownloads / 7
  );
  const starMilestone =
    totalStars > 0 ? computeNextMilestone(totalStars, Math.max(0, starsGrowth7d / 7)) : null;

  const last7Dates = Array.from({ length: 7 }, (_, idx) => addUtcDays(to, -(6 - idx)));

  const assets = targetRows.map((t) => {
    const ts = targetStatsMap.get(t.id);
    const proj = projectById.get(t.projectId);
    const cumulative =
      t.platform === 'vscode' && vscodeMode === 'total'
        ? t.latestCumulative + t.latestSecondaryCumulative
        : t.latestCumulative;

    return {
      id: t.id,
      projectId: t.projectId,
      projectSlug: proj?.slug ?? '',
      projectName: proj?.name ?? '',
      platform: t.platform as PlatformType,
      platformLabel: PLATFORM_LABELS[t.platform as PlatformType] ?? t.platform,
      platformColor: PLATFORM_COLORS[t.platform as PlatformType] ?? '#71717A',
      identifier: t.identifier,
      displayName: t.displayName,
      countsTowardTotal: t.countsTowardTotal,
      latestVersion: t.latestVersion,
      cumulative,
      installsOnly: t.platform === 'vscode' ? t.latestCumulative : null,
      updatesOnly: t.platform === 'vscode' ? t.latestSecondaryCumulative : null,
      dailyAvg: Math.round((ts?.periodDownloads ?? 0) / rangeDays),
      periodDownloads: ts?.periodDownloads ?? 0,
      latestDayDownloads: ts?.latestDayDownloads ?? 0,
      sparkline7d: last7Dates.map((d) => ts?.sparkline.get(d) ?? 0),
      ratingAvg: t.latestRatingAvg,
      ratingCount: t.latestRatingCount,
      stars: t.latestStars,
      marketRank: t.latestMarketRank,
      externalUrl: t.externalUrl,
      iconUrl: t.iconUrl ?? proj?.iconUrl ?? null,
      lastSyncedAt: t.lastSyncedAt?.getTime() ?? null,
      lastSyncStatus: t.lastSyncStatus,
      lastSyncError: t.lastSyncError,
      extra: ts?.latestExtra ?? null,
    };
  });

  const channelTotalPeriod = Array.from(channelPeriodMap.values()).reduce(
    (s, c) => s + c.downloads,
    0
  );

  const channels = Array.from(channelPeriodMap.entries())
    .map(([platform, stats]) => ({
      platform: platform as PlatformType,
      label: PLATFORM_LABELS[platform as PlatformType] ?? platform,
      color: PLATFORM_COLORS[platform as PlatformType] ?? '#71717A',
      downloads: stats.downloads,
      cumulative: stats.cumulative,
      sharePct:
        channelTotalPeriod > 0
          ? Number(((stats.downloads / channelTotalPeriod) * 100).toFixed(1))
          : 0,
      growth7dPct: computePctChange(stats.last7d, stats.prev7d),
    }))
    .sort((a, b) => b.downloads - a.downloads);

  const recentReleasesRaw =
    targetIds.length > 0
      ? await db
          .select({
            version: releaseEvents.version,
            tagName: releaseEvents.tagName,
            publishedDate: releaseEvents.publishedDate,
            releaseUrl: releaseEvents.releaseUrl,
            targetId: releaseEvents.targetId,
          })
          .from(releaseEvents)
          .where(inArray(releaseEvents.targetId, targetIds))
          .orderBy(desc(releaseEvents.publishedDate))
          .limit(12)
      : [];

  const releaseImpacts = computeReleaseImpacts(
    dailyTotalByDate,
    recentReleasesRaw.map((r) => ({
      ...r,
      platform: targetById.get(r.targetId)?.platform ?? '',
    }))
  ).slice(0, 6);

  const [latestSync] = await db
    .select()
    .from(syncLogs)
    .orderBy(desc(syncLogs.startedAt))
    .limit(1);

  // Build global per-project rankings & enriched project metadata across ALL projects
  const extraTargetIdsForRanking = selectedProject
    ? allTargets
        .filter((t) => t.projectId !== selectedProject.id && t.countsTowardTotal)
        .map((t) => t.id)
    : [];
  const rankingStart = from < prev7Start ? from : prev7Start;
  const extraMetricRows =
    extraTargetIdsForRanking.length > 0
      ? await db
          .select()
          .from(dailyMetrics)
          .where(
            and(
              inArray(dailyMetrics.targetId, extraTargetIdsForRanking),
              gte(dailyMetrics.metricDate, rankingStart),
              lte(dailyMetrics.metricDate, to)
            )
          )
      : [];

  const allTargetById = new Map(allTargets.map((t) => [t.id, t]));
  const allMetricsForRanking = selectedProject
    ? [...metricRows, ...extraMetricRows]
    : metricRows;

  const projMetricAgg = new Map<
    string,
    {
      periodDownloads: number;
      last7dDownloads: number;
      prev7dDownloads: number;
      sparkline: Map<string, number>;
    }
  >();

  for (const m of allMetricsForRanking) {
    const t = allTargetById.get(m.targetId);
    if (!t || !t.countsTowardTotal) continue;
    const val = rowValue(m, t);
    const agg = projMetricAgg.get(t.projectId) ?? {
      periodDownloads: 0,
      last7dDownloads: 0,
      prev7dDownloads: 0,
      sparkline: new Map<string, number>(),
    };
    if (m.metricDate >= from && m.metricDate <= to) {
      agg.periodDownloads += val;
    }
    if (m.metricDate >= d7Start && m.metricDate <= to) {
      agg.last7dDownloads += val;
      agg.sparkline.set(m.metricDate, (agg.sparkline.get(m.metricDate) ?? 0) + val);
    }
    if (m.metricDate >= prev7Start && m.metricDate <= prev7End) {
      agg.prev7dDownloads += val;
    }
    projMetricAgg.set(t.projectId, agg);
  }

  const latestStarSnapshotByRepo = new Map<string, typeof starSnapshots.$inferSelect>();
  for (const row of allProjectStarRows) {
    latestStarSnapshotByRepo.set(row.repoSlug, row);
  }

  const rawRankedProjects: RankedProjectItem[] = allProjects.map((p) => {
    const pTargets = allTargets.filter((t) => t.projectId === p.id);
    const agg = projMetricAgg.get(p.id);
    const totalCum = pTargets
      .filter((t) => t.countsTowardTotal)
      .reduce(
        (sum, t) =>
          sum +
          (t.platform === 'vscode' && vscodeMode === 'total'
            ? t.latestCumulative + t.latestSecondaryCumulative
            : t.latestCumulative),
        0
      );

    const distinctPlatforms = Array.from(
      new Set(pTargets.map((t) => t.platform as PlatformType))
    );
    const primaryObjectType = inferProjectObjectType(distinctPlatforms);

    const pStarInputs: RepoStarInput[] = [];
    const pSlugs = repoSlugsByProjectId.get(p.id) ?? new Set<string>();
    let pForks = 0;
    for (const slug of pSlugs) {
      const snap = latestStarSnapshotByRepo.get(slug);
      if (snap) {
        pStarInputs.push({
          repoSlug: slug,
          stars: snap.stars,
          source: snap.source === 'dsh_catalog' ? 'dsh_catalog' : 'github_api',
        });
        pForks += snap.forks ?? 0;
      }
    }
    for (const t of pTargets) {
      if (
        (t.platform === 'github_release' || t.platform === 'dsh_market') &&
        t.latestStars !== null
      ) {
        pStarInputs.push({
          repoSlug: t.identifier.toLowerCase(),
          stars: t.latestStars,
          source: t.platform === 'github_release' ? 'github_api' : 'dsh_catalog',
        });
      }
    }
    const pStars = deduplicateAndSumRepoStars(pStarInputs).totalStars;

    let pBestMarketRank: number | null = null;
    let pLatestVersion: string | null = null;
    let pIconUrl = p.iconUrl;
    for (const t of pTargets) {
      if (
        t.platform === 'dsh_market' &&
        t.latestMarketRank !== null &&
        (pBestMarketRank === null || t.latestMarketRank < pBestMarketRank)
      ) {
        pBestMarketRank = t.latestMarketRank;
      }
      if (!pLatestVersion && t.latestVersion) {
        pLatestVersion = t.latestVersion;
      }
      if (!pIconUrl && t.iconUrl) {
        pIconUrl = t.iconUrl;
      }
    }

    const last7d = agg?.last7dDownloads ?? 0;
    const prev7d = agg?.prev7dDownloads ?? 0;
    const growth7dPct = computePctChange(last7d, prev7d);
    const { score, grade } = computeCompositeInfluenceScore({
      totalCumulative: totalCum,
      last7dDownloads: last7d,
      stars: pStars,
      platformCount: distinctPlatforms.length,
    });

    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      repoUrl: p.repoUrl,
      homepageUrl: p.homepageUrl,
      iconUrl: pIconUrl,
      sortOrder: p.sortOrder,
      isPinned: p.sortOrder < 0,
      totalCumulative: totalCum,
      periodDownloads: agg?.periodDownloads ?? 0,
      last7dDownloads: last7d,
      prev7dDownloads: prev7d,
      growth7dPct,
      stars: pStars,
      forks: pForks,
      marketRank: pBestMarketRank,
      platforms: distinctPlatforms,
      primaryObjectType,
      targetCount: pTargets.length,
      latestVersion: pLatestVersion,
      sparkline7d: last7Dates.map((d) => agg?.sparkline.get(d) ?? 0),
      compositeScore: score,
      grade,
    };
  });

  const projectRankings = sortRankedProjects(rawRankedProjects, 'score', 'desc');
  const rankedById = new Map(rawRankedProjects.map((r) => [r.id, r]));

  return {
    range: { from, to, days: rangeDays },
    projects: allProjects.map((p) => {
      const r = rankedById.get(p.id);
      return {
        id: p.id,
        slug: p.slug,
        name: p.name,
        description: p.description,
        repoUrl: p.repoUrl,
        homepageUrl: p.homepageUrl,
        iconUrl: r?.iconUrl ?? p.iconUrl,
        sortOrder: p.sortOrder,
        isPinned: p.sortOrder < 0,
        totalCumulative: r?.totalCumulative ?? 0,
        periodDownloads: r?.periodDownloads ?? 0,
        last7dDownloads: r?.last7dDownloads ?? 0,
        growth7dPct: r?.growth7dPct ?? null,
        stars: r?.stars ?? 0,
        forks: r?.forks ?? 0,
        marketRank: r?.marketRank ?? null,
        platforms: r?.platforms ?? [],
        primaryObjectType: r?.primaryObjectType ?? 'github_repo',
        targetCount: r?.targetCount ?? 0,
        compositeScore: r?.compositeScore ?? 0,
        grade: r?.grade ?? 'C',
      };
    }),
    projectRankings,
    selectedProject: selectedProject ?? null,
    kpis: {
      totalCumulative,
      periodDownloads,
      periodGrowthPct: computePctChange(periodDownloads, prevPeriodDownloads),
      latestDayDownloads: latestDayTotal,
      latestDayDate,
      last7dDownloads,
      last7dGrowthPct: computePctChange(last7dDownloads, prev7dDownloads),
      last30dDownloads,
      dailyAvg: Math.round(periodDownloads / rangeDays),
      bestMarketRank,
      totalStars,
      starsGrowth7d,
      starsSource: starSummary.source,
      totalForks,
      totalWatchers,
      downloadsPerStar,
      downloadMilestone,
      starMilestone,
      avgRating:
        totalRatingCount > 0 ? Number((weightedRatingSum / totalRatingCount).toFixed(2)) : null,
      totalRatingCount,
      dshAuditInfo,
    },
    channels,
    assets,
    releaseImpacts,
    syncStatus: {
      lastSyncedAt: latestSync?.finishedAt?.getTime() ?? latestSync?.startedAt?.getTime() ?? null,
      status: latestSync?.status ?? 'pending',
      errorCount: targetRows.filter((t) => t.lastSyncStatus === 'error').length,
    },
  };
}

export interface TimeseriesQueryParams {
  projectId?: string;
  targetIds?: string[];
  from?: string;
  to?: string;
  granularity?: Granularity;
  mode?: 'daily' | 'cumulative';
  groupBy?: 'platform' | 'target' | 'project';
  vscodeMode?: VscodeMode;
}

export async function getTimeseriesData(params: TimeseriesQueryParams = {}) {
  await ensureSchema();
  const to = params.to || utcToday();
  const from = params.from || utcDaysAgo(29);
  const granularity: Granularity = params.granularity ?? 'day';
  const mode = params.mode === 'cumulative' ? 'cumulative' : 'daily';
  const groupBy = params.groupBy ?? 'platform';
  const vscodeMode: VscodeMode = params.vscodeMode === 'total' ? 'total' : 'installs';

  const allProjects = await db.select().from(projects);
  const projectMap = new Map(allProjects.map((p) => [p.id, p]));

  let targetRows = await db.select().from(targets);
  if (params.targetIds && params.targetIds.length > 0) {
    const idSet = new Set(params.targetIds);
    targetRows = targetRows.filter((t) => idSet.has(t.id));
  } else if (params.projectId) {
    targetRows = targetRows.filter((t) => t.projectId === params.projectId);
  }

  // Only aggregate counted targets in download trend charts
  const countedTargets = targetRows.filter((t) => t.countsTowardTotal);
  const targetIds = countedTargets.map((t) => t.id);

  if (targetIds.length === 0) {
    return {
      range: { from, to, granularity, mode },
      dates: [],
      series: [],
      total: [],
      ma7: [],
      forecast: { dates: [], values: [], upper: [], lower: [] },
      releases: [],
      annotations: [],
      versionBreakdown: { dates: [], versions: [], series: [] },
    };
  }

  const metricRows = await db
    .select()
    .from(dailyMetrics)
    .where(
      and(
        inArray(dailyMetrics.targetId, targetIds),
        gte(dailyMetrics.metricDate, from),
        lte(dailyMetrics.metricDate, to)
      )
    )
    .orderBy(asc(dailyMetrics.metricDate));

  const targetMap = new Map(countedTargets.map((t) => [t.id, t]));

  const bucketSet = new Set<string>();
  const seriesBuckets = new Map<
    string,
    {
      key: string;
      label: string;
      color: string;
      values: Map<string, number>;
      interpolated: Map<string, boolean>;
      anomalies: Map<string, string>;
    }
  >();

  // For day granularity, prefill continuous UTC dates so gaps show cleanly
  if (granularity === 'day') {
    const days = Math.min(800, Math.max(1, diffUtcDays(from, to) + 1));
    for (let i = 0; i < days; i++) {
      bucketSet.add(addUtcDays(from, i));
    }
  }

  const npmMirrorRows: Array<{ metricDate: string; extraJson: string | null }> = [];

  for (const m of metricRows) {
    const t = targetMap.get(m.targetId);
    if (!t) continue;

    if (t.platform === 'npmmirror' && m.extraJson) {
      npmMirrorRows.push({ metricDate: m.metricDate, extraJson: m.extraJson });
    }

    const bucket = getBucketKey(m.metricDate, granularity);
    bucketSet.add(bucket);

    let key: string;
    let label: string;
    let color: string;

    if (groupBy === 'project') {
      const proj = projectMap.get(t.projectId);
      key = `project:${t.projectId}`;
      label = proj?.name ?? t.displayName;
      color = PLATFORM_COLORS[t.platform as PlatformType] ?? '#3B82F6';
    } else if (groupBy === 'target') {
      key = `target:${t.id}`;
      label = t.displayName;
      color = PLATFORM_COLORS[t.platform as PlatformType] ?? '#3B82F6';
    } else {
      key = `platform:${t.platform}`;
      label = PLATFORM_LABELS[t.platform as PlatformType] ?? t.platform;
      color = PLATFORM_COLORS[t.platform as PlatformType] ?? '#71717A';
    }

    const entry = seriesBuckets.get(key) ?? {
      key,
      label,
      color,
      values: new Map<string, number>(),
      interpolated: new Map<string, boolean>(),
      anomalies: new Map<string, string>(),
    };

    const dailyVal =
      t.platform === 'vscode' && vscodeMode === 'total'
        ? m.dailyDownloads + m.secondaryDaily
        : m.dailyDownloads;

    const cumVal =
      t.platform === 'vscode' && vscodeMode === 'total'
        ? (m.cumulativeDownloads ?? 0) + (m.secondaryCumulative ?? 0)
        : (m.cumulativeDownloads ?? 0);

    if (mode === 'cumulative') {
      // Take max cumulative within bucket for week/month, or sum across targets in same group
      if (granularity === 'day') {
        entry.values.set(bucket, (entry.values.get(bucket) ?? 0) + cumVal);
      } else {
        entry.values.set(bucket, Math.max(entry.values.get(bucket) ?? 0, cumVal));
      }
    } else {
      entry.values.set(bucket, (entry.values.get(bucket) ?? 0) + dailyVal);
    }

    if (m.isInterpolated) {
      entry.interpolated.set(bucket, true);
    }
    if (m.anomalyFlag) {
      entry.anomalies.set(bucket, m.anomalyFlag);
    }

    seriesBuckets.set(key, entry);
  }

  const dates = Array.from(bucketSet).sort();

  const palette = ['#E11D48', '#0EA5E9', '#8B5CF6', '#10B981', '#2563EB', '#D97706'];
  let idx = 0;
  const series = Array.from(seriesBuckets.values()).map((s) => {
    const assignedColor =
      groupBy === 'platform' ? s.color : palette[idx++ % palette.length];
    const rawVals = dates.map((d) => s.values.get(d) ?? 0);
    // Forward-fill zero gaps in cumulative mode so line doesn't drop to 0 on days before sync
    const finalVals =
      mode === 'cumulative'
        ? rawVals.map((v, i, arr) => {
            if (v > 0 || i === 0) return v;
            return arr[i - 1];
          })
        : rawVals;

    return {
      key: s.key,
      label: s.label,
      color: assignedColor,
      values: finalVals,
      interpolated: dates.map((d) => Boolean(s.interpolated.get(d))),
      anomalies: dates.map((d) => s.anomalies.get(d) ?? null),
    };
  });

  const total = dates.map((_, i) =>
    series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)
  );

  const ma7 = mode === 'daily' ? computeSMA(total, 7) : [];

  const relRows = await db
    .select({
      version: releaseEvents.version,
      tagName: releaseEvents.tagName,
      publishedDate: releaseEvents.publishedDate,
      releaseUrl: releaseEvents.releaseUrl,
      targetId: releaseEvents.targetId,
    })
    .from(releaseEvents)
    .where(
      and(
        inArray(releaseEvents.targetId, targetIds),
        gte(releaseEvents.publishedDate, from),
        lte(releaseEvents.publishedDate, to)
      )
    )
    .orderBy(asc(releaseEvents.publishedDate));

  const seenRel = new Set<string>();
  const releases = relRows
    .map((r) => ({
      version: r.version,
      tagName: r.tagName,
      publishedDate: getBucketKey(r.publishedDate, granularity),
      rawDate: r.publishedDate,
      platform: targetMap.get(r.targetId)?.platform ?? '',
      releaseUrl: r.releaseUrl,
    }))
    .filter((r) => {
      const k = `${r.publishedDate}:${r.version}`;
      if (seenRel.has(k)) return false;
      seenRel.add(k);
      return true;
    })
    .slice(0, 24);

  const versionBreakdown = aggregateVersionBreakdown(npmMirrorRows);
  const nonZeroDailyTotal = total.filter((v, i) => !(i === total.length - 1 && v === 0));
  const lastCompletedIdx =
    total.length > 0 && total[total.length - 1] === 0 && total.length > 1
      ? total.length - 2
      : total.length - 1;
  const forecast =
    granularity === 'day' && mode === 'daily' && lastCompletedIdx >= 2
      ? computeForecast(dates[lastCompletedIdx], nonZeroDailyTotal, 14)
      : { dates: [], values: [], upper: [], lower: [] };

  const annConditions = [
    gte(growthAnnotations.eventDate, from),
    lte(growthAnnotations.eventDate, to),
  ];
  if (params.projectId) {
    annConditions.push(
      or(eq(growthAnnotations.projectId, params.projectId), isNull(growthAnnotations.projectId))!
    );
  }
  const annRows = await db
    .select()
    .from(growthAnnotations)
    .where(and(...annConditions))
    .orderBy(asc(growthAnnotations.eventDate));

  const annotations = annRows.map((a) => ({
    id: a.id,
    eventDate: a.eventDate,
    bucketDate: getBucketKey(a.eventDate, granularity),
    category: a.category,
    title: a.title,
    url: a.url,
  }));

  return {
    range: { from, to, granularity, mode },
    dates,
    series,
    total,
    ma7,
    forecast,
    releases,
    annotations,
    versionBreakdown,
  };
}

export async function getStarHistoryData(projectId?: string) {
  await ensureSchema();
  const projectRows = projectId
    ? await db.select().from(projects).where(eq(projects.id, projectId))
    : await db.select().from(projects);

  const allTargets = projectId
    ? await db.select().from(targets).where(eq(targets.projectId, projectId))
    : await db.select().from(targets);

  const repoSet = new Set<string>();
  for (const p of projectRows) {
    if (p.repoUrl?.includes('github.com/')) {
      try {
        repoSet.add(normalizeGitHubRepoSlug(p.repoUrl).toLowerCase());
      } catch {
        // ignore
      }
    }
  }
  for (const t of allTargets) {
    if (t.platform === 'github_release' && t.identifier.includes('/')) {
      repoSet.add(t.identifier.toLowerCase());
    }
  }

  const repos = Array.from(repoSet);
  if (repos.length === 0) {
    return { dates: [], totalStars: [], repos: [] };
  }

  const rows = await db
    .select()
    .from(starSnapshots)
    .where(inArray(starSnapshots.repoSlug, repos))
    .orderBy(asc(starSnapshots.metricDate));

  const dateSet = new Set<string>();
  const byRepo = new Map<string, Array<typeof starSnapshots.$inferSelect>>();

  for (const r of rows) {
    dateSet.add(r.metricDate);
    const list = byRepo.get(r.repoSlug) ?? [];
    list.push(r);
    byRepo.set(r.repoSlug, list);
  }

  const dates = Array.from(dateSet).sort();
  const repoDetails = repos.map((slug) => {
    const list = byRepo.get(slug) ?? [];
    const latest = list[list.length - 1];
    const d7Ago = utcDaysAgo(7);
    const prev7 = [...list].reverse().find((r) => r.metricDate <= d7Ago) ?? list[0];
    let growth7d = 0;
    if (latest && prev7 && prev7.metricDate < latest.metricDate) {
      const span = Math.max(1, diffUtcDays(prev7.metricDate, latest.metricDate));
      growth7d = Math.round(((latest.stars - prev7.stars) / span) * 7);
    }

    // Build forward-filled series across aligned dates
    const mapByDate = new Map(list.map((r) => [r.metricDate, r.stars]));
    let lastVal = 0;
    const series = dates.map((d) => {
      if (mapByDate.has(d)) lastVal = mapByDate.get(d)!;
      return lastVal;
    });

    return {
      repoSlug: slug,
      stars: latest?.stars ?? 0,
      forks: latest?.forks ?? null,
      watchers: latest?.watchers ?? null,
      openIssues: latest?.openIssues ?? null,
      source: latest?.source ?? 'none',
      growth7d,
      series,
    };
  });

  const totalStars = dates.map((_, idx) =>
    repoDetails.reduce((sum, r) => sum + (r.series[idx] ?? 0), 0)
  );

  return {
    dates,
    totalStars,
    repos: repoDetails,
  };
}
