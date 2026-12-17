import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { catalogCacheMeta, targets } from '@/db/schema';
import { getGitHubRateLimitSnapshot } from '@/collectors/github-client';
import { reconcileProjectData } from '@/collectors/reconcile';
import { canReadPublic } from '@/lib/auth';
import { getEffectiveGithubToken, getNetworkConfig } from '@/lib/settings';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await ensureSchema();

  const [netCfg, githubToken, allTargets, catalogRows, reconcile] = await Promise.all([
    getNetworkConfig(),
    getEffectiveGithubToken(),
    db.select().from(targets),
    db
      .select()
      .from(catalogCacheMeta)
      .where(eq(catalogCacheMeta.sourceKey, 'awesome-dsh-plugins-json'))
      .limit(1),
    reconcileProjectData(undefined, false),
  ]);

  let githubApiHost = 'api.github.com';
  try {
    githubApiHost = new URL(netCfg.githubApiBase).hostname;
  } catch {
    githubApiHost = 'api.github.com';
  }

  const catalogMeta = catalogRows[0] ?? null;
  const lastCheckedMs = catalogMeta?.lastCheckedAt?.getTime() ?? null;
  const ageHours =
    lastCheckedMs !== null
      ? Number(((Date.now() - lastCheckedMs) / 3_600_000).toFixed(1))
      : null;

  const countedTargets = allTargets.filter((t) => t.countsTowardTotal).length;
  const metadataOnlyTargets = allTargets.length - countedTargets;
  const errorTargets = allTargets.filter((t) => t.lastSyncStatus === 'error').length;
  const activePlatforms = Array.from(new Set(allTargets.map((t) => t.platform)));

  const interpolatedDays30d = reconcile.projects.reduce(
    (s, p) => s + p.dataQuality.interpolatedDays30d,
    0
  );
  const negativeDeltaDays30d = reconcile.projects.reduce(
    (s, p) => s + p.dataQuality.negativeDeltaDays30d,
    0
  );

  return NextResponse.json({
    checkedAtMs: Date.now(),
    network: {
      proxyMode: netCfg.proxyMode,
      isUsingProxy: Boolean(netCfg.effectiveProxyUrl),
      hasSystemProxy: Boolean(netCfg.detectedSystemProxy),
      hasManualProxy: Boolean(netCfg.manualProxyUrl),
      githubApiHost,
    },
    github: {
      hasToken: Boolean(githubToken),
      rateLimit: getGitHubRateLimitSnapshot(),
    },
    catalogCache: {
      itemCount: catalogMeta?.itemCount ?? null,
      lastCheckedAtMs: lastCheckedMs,
      lastChangedAtMs: catalogMeta?.lastChangedAt?.getTime() ?? null,
      ageHours,
    },
    integrity: {
      overallScore: reconcile.overallScore,
      totalProjects: reconcile.projects.length,
      totalTargets: allTargets.length,
      countedTargets,
      metadataOnlyTargets,
      errorTargets,
      interpolatedDays30d,
      negativeDeltaDays30d,
      activePlatforms,
    },
  });
}
