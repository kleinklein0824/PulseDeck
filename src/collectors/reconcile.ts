import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { dailyMetrics, projects, starSnapshots, targets } from '@/db/schema';
import { loadDshMarketCatalog } from './catalog-cache';
import { utcDaysAgo } from './delta-engine';
import { getGitHubRateLimitSnapshot, normalizeGitHubRepoSlug } from './github-client';
import { fetchJsonWithRetry } from './http';
import { formatNpmDownloadsPath } from './adapters/npm';

export interface ReconciliationCheck {
  projectId: string;
  projectSlug: string;
  projectName: string;
  npmReconciliation: Array<{
    identifier: string;
    local30d: number;
    officialLastMonth: number | null;
    driftPct: number | null;
    status: 'verified' | 'minor_drift' | 'unavailable';
  }>;
  dshReconciliation: {
    catalog30d: number | null;
    localNpmAndMirror30d: number;
    driftPct: number | null;
    status: 'verified' | 'minor_drift' | 'not_applicable';
  };
  starVerification: {
    repoSlug: string | null;
    stars: number | null;
    source: 'github_api' | 'dsh_catalog' | 'none';
    capturedAtMs: number | null;
  };
  dataQuality: {
    interpolatedDays30d: number;
    negativeDeltaDays30d: number;
    syncErrorTargets: number;
  };
}

export interface ReconciliationReport {
  checkedAtMs: number;
  liveChecked: boolean;
  overallScore: number;
  githubRateLimit: ReturnType<typeof getGitHubRateLimitSnapshot>;
  projects: ReconciliationCheck[];
}

export async function reconcileProjectData(
  projectId?: string,
  live = false
): Promise<ReconciliationReport> {
  await ensureSchema();
  const projectRows = projectId
    ? await db.select().from(projects).where(eq(projects.id, projectId))
    : await db.select().from(projects);

  const allTargets = await db.select().from(targets);
  const allStars = await db
    .select()
    .from(starSnapshots)
    .orderBy(desc(starSnapshots.metricDate));

  const since30 = utcDaysAgo(30);
  const targetIds = allTargets.map((t) => t.id);
  const recentMetrics =
    targetIds.length > 0
      ? await db
          .select()
          .from(dailyMetrics)
          .where(
            and(
              inArray(dailyMetrics.targetId, targetIds),
              gte(dailyMetrics.metricDate, since30)
            )
          )
      : [];

  let catalog: Awaited<ReturnType<typeof loadDshMarketCatalog>> | null = null;
  try {
    catalog = await loadDshMarketCatalog({});
  } catch {
    catalog = null;
  }

  const checks: ReconciliationCheck[] = [];
  let penaltyPoints = 0;

  for (const proj of projectRows) {
    const pTargets = allTargets.filter((t) => t.projectId === proj.id);
    const pTargetIds = new Set(pTargets.map((t) => t.id));
    const pMetrics = recentMetrics.filter((m) => pTargetIds.has(m.targetId));

    const npmReconciliation: ReconciliationCheck['npmReconciliation'] = [];
    let localNpm30d = 0;
    let localMirror30d = 0;

    for (const t of pTargets) {
      const tMetrics = pMetrics.filter((m) => m.targetId === t.id);
      const sum30 = tMetrics.reduce((s, m) => s + m.dailyDownloads, 0);

      if (t.platform === 'npm') {
        localNpm30d += sum30;
        let officialLastMonth: number | null = null;
        let driftPct: number | null = null;
        let status: 'verified' | 'minor_drift' | 'unavailable' = 'unavailable';

        if (live) {
          try {
            const point = await fetchJsonWithRetry<{ downloads?: number }>(
              `https://api.npmjs.org/downloads/point/last-month/${formatNpmDownloadsPath(t.identifier)}`,
              { timeoutMs: 8_000, maxRetries: 1 }
            );
            if (typeof point.downloads === 'number') {
              officialLastMonth = point.downloads;
              if (point.downloads > 0) {
                driftPct = Number(
                  ((Math.abs(sum30 - point.downloads) / point.downloads) * 100).toFixed(2)
                );
                status = driftPct <= 5 ? 'verified' : 'minor_drift';
                if (driftPct > 10) penaltyPoints += 10;
              } else {
                driftPct = 0;
                status = 'verified';
              }
            }
          } catch {
            status = 'unavailable';
          }
        }

        npmReconciliation.push({
          identifier: t.identifier,
          local30d: sum30,
          officialLastMonth,
          driftPct,
          status,
        });
      } else if (t.platform === 'npmmirror') {
        localMirror30d += sum30;
      }
    }

    // Check dsh-market catalog reconciliation
    const dshTarget = pTargets.find((t) => t.platform === 'dsh_market');
    const catalogEntry = dshTarget && catalog
      ? catalog.byRepo.get(dshTarget.identifier.toLowerCase()) ??
        catalog.byName.get(dshTarget.identifier.toLowerCase())
      : undefined;

    const catalog30d = catalogEntry?.downloads ?? (dshTarget ? dshTarget.latestCumulative : null);
    const localNpmAndMirror30d = localNpm30d + localMirror30d;
    let dshDriftPct: number | null = null;
    let dshStatus: 'verified' | 'minor_drift' | 'not_applicable' = 'not_applicable';

    if (dshTarget && catalog30d && catalog30d > 0) {
      dshDriftPct = Number(
        ((Math.abs(localNpmAndMirror30d - catalog30d) / catalog30d) * 100).toFixed(2)
      );
      dshStatus = dshDriftPct <= 10 ? 'verified' : 'minor_drift';
    }

    // Authoritative Star verification
    let repoSlug: string | null = null;
    if (proj.repoUrl?.includes('github.com/')) {
      try {
        repoSlug = normalizeGitHubRepoSlug(proj.repoUrl).toLowerCase();
      } catch {
        repoSlug = null;
      }
    } else {
      const ghTarget = pTargets.find((t) => t.platform === 'github_release');
      if (ghTarget) repoSlug = ghTarget.identifier.toLowerCase();
    }

    const latestStarSnap = repoSlug
      ? allStars.find((s) => s.repoSlug === repoSlug && s.source === 'github_api') ??
        allStars.find((s) => s.repoSlug === repoSlug)
      : undefined;

    const ghTarget = pTargets.find((t) => t.platform === 'github_release');
    let starSource: 'github_api' | 'dsh_catalog' | 'none' = 'none';
    let starCount: number | null = null;
    let starCapturedAtMs: number | null = null;

    if (latestStarSnap) {
      starSource = 'github_api';
      starCount = latestStarSnap.stars;
      starCapturedAtMs = latestStarSnap.capturedAt.getTime();
    } else if (ghTarget?.latestStars !== null && ghTarget?.latestStars !== undefined) {
      starSource = 'github_api';
      starCount = ghTarget.latestStars;
      starCapturedAtMs = ghTarget.lastSyncedAt?.getTime() ?? null;
    } else if (dshTarget?.latestStars !== null && dshTarget?.latestStars !== undefined) {
      starSource = 'dsh_catalog';
      starCount = dshTarget.latestStars;
      starCapturedAtMs = dshTarget.lastSyncedAt?.getTime() ?? null;
      penaltyPoints += 4;
    }

    const interpolatedDays30d = pMetrics.filter((m) => m.isInterpolated).length;
    const negativeDeltaDays30d = pMetrics.filter(
      (m) => m.anomalyFlag === 'NEGATIVE_DELTA'
    ).length;
    const syncErrorTargets = pTargets.filter((t) => t.lastSyncStatus === 'error').length;

    penaltyPoints += syncErrorTargets * 8 + negativeDeltaDays30d * 2;

    checks.push({
      projectId: proj.id,
      projectSlug: proj.slug,
      projectName: proj.name,
      npmReconciliation,
      dshReconciliation: {
        catalog30d,
        localNpmAndMirror30d,
        driftPct: dshDriftPct,
        status: dshStatus,
      },
      starVerification: {
        repoSlug,
        stars: starCount,
        source: starSource,
        capturedAtMs: starCapturedAtMs,
      },
      dataQuality: {
        interpolatedDays30d,
        negativeDeltaDays30d,
        syncErrorTargets,
      },
    });
  }

  return {
    checkedAtMs: Date.now(),
    liveChecked: live,
    overallScore: Math.max(0, Math.min(100, 100 - penaltyPoints)),
    githubRateLimit: getGitHubRateLimitSnapshot(),
    projects: checks,
  };
}
