import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import {
  dailyMetrics,
  githubTrafficDaily,
  githubTrafficReferrers,
  growthAnnotations,
  projects,
  releaseEvents,
  starSnapshots,
  targets,
} from '@/db/schema';
import { addUtcDays, utcDaysAgo } from '@/collectors/delta-engine';
import {
  extractScopedRepoSlugs,
  getStoredTrafficSyncMeta,
  type StoredTrafficSyncMeta,
} from '@/collectors/github-traffic';
import { deduplicateAndSumRepoStars, type RepoStarInput } from '@/lib/analytics';
import {
  computeAuthenticityReport,
  DEFAULT_PROJECT_AUTHENTICITY_CONFIG,
  type AuthenticityPreset,
  type AuthenticityReport,
  type AuthenticityStoredConfig,
  type AuthorDeductionManualLog,
  type DailyChannelRow,
  type ProjectAuthenticityConfig,
} from '@/lib/authenticity-engine';
import { getGitHubAccountProfile } from '@/lib/github-oauth';
import { getEffectiveGithubTokenInfo, getSetting, setSetting } from '@/lib/settings';

export * from '@/lib/authenticity-engine';

export const AUTHENTICITY_CONFIG_KEY = 'authenticity_config_v1';

const PresetSchema = z.enum(['conservative', 'balanced', 'relaxed']);
const ManualLogSchema = z.object({
  id: z.string().min(1),
  projectId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  platform: z.enum(['npm', 'npmmirror', 'github_release', 'all']),
  count: z.number().int().min(1).max(100_000),
  note: z.string().max(120).default(''),
});

const StoredConfigSchema = z.object({
  defaultPreset: PresetSchema.default('balanced'),
  byProject: z
    .record(
      z.string(),
      z.object({
        preset: PresetSchema.optional(),
        perReleaseNpm: z.number().int().min(0).max(500).optional(),
        perReleaseMirror: z.number().int().min(0).max(500).optional(),
        perReleaseGithub: z.number().int().min(0).max(500).optional(),
      })
    )
    .default({}),
  manualLogs: z.array(ManualLogSchema).default([]),
});

export function getDefaultStoredAuthenticityConfig(): AuthenticityStoredConfig {
  return {
    defaultPreset: 'balanced',
    byProject: {},
    manualLogs: [],
  };
}

export async function getAuthenticityConfig(): Promise<AuthenticityStoredConfig> {
  const raw = await getSetting(AUTHENTICITY_CONFIG_KEY).catch(() => null);
  if (!raw) return getDefaultStoredAuthenticityConfig();
  try {
    const parsed = StoredConfigSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : getDefaultStoredAuthenticityConfig();
  } catch {
    return getDefaultStoredAuthenticityConfig();
  }
}

export interface AuthenticityConfigPatch {
  scopeKey: string; // '__all__' or projectId
  preset?: AuthenticityPreset;
  perReleaseNpm?: number;
  perReleaseMirror?: number;
  perReleaseGithub?: number;
  addManualLog?: {
    projectId: string;
    date: string;
    platform: 'npm' | 'npmmirror' | 'github_release' | 'all';
    count: number;
    note?: string;
  };
  deleteManualLogId?: string;
}

export async function saveAuthenticityConfig(
  patch: AuthenticityConfigPatch
): Promise<AuthenticityStoredConfig> {
  const current = await getAuthenticityConfig();
  const scopeKey = patch.scopeKey || '__all__';
  const prevProj = current.byProject[scopeKey] ?? {};

  const nextByProject: AuthenticityStoredConfig['byProject'] = {
    ...current.byProject,
    [scopeKey]: {
      ...prevProj,
      ...(patch.preset !== undefined ? { preset: patch.preset } : {}),
      ...(patch.perReleaseNpm !== undefined
        ? { perReleaseNpm: Math.max(0, Math.round(patch.perReleaseNpm)) }
        : {}),
      ...(patch.perReleaseMirror !== undefined
        ? { perReleaseMirror: Math.max(0, Math.round(patch.perReleaseMirror)) }
        : {}),
      ...(patch.perReleaseGithub !== undefined
        ? { perReleaseGithub: Math.max(0, Math.round(patch.perReleaseGithub)) }
        : {}),
    },
  };

  let nextLogs = [...current.manualLogs];
  if (patch.deleteManualLogId) {
    nextLogs = nextLogs.filter((l) => l.id !== patch.deleteManualLogId);
  }
  if (patch.addManualLog) {
    const entry: AuthorDeductionManualLog = {
      id: nanoid(10),
      projectId: patch.addManualLog.projectId || '',
      date: patch.addManualLog.date,
      platform: patch.addManualLog.platform,
      count: Math.max(1, Math.round(patch.addManualLog.count)),
      note: (patch.addManualLog.note ?? '').trim().slice(0, 120),
    };
    nextLogs = [entry, ...nextLogs].slice(0, 200);
  }

  const next: AuthenticityStoredConfig = {
    defaultPreset:
      scopeKey === '__all__' && patch.preset ? patch.preset : current.defaultPreset,
    byProject: nextByProject,
    manualLogs: nextLogs,
  };

  await setSetting(AUTHENTICITY_CONFIG_KEY, JSON.stringify(next));
  return next;
}

export interface AuthenticityTrafficDailyPoint {
  date: string;
  viewsCount: number;
  viewsUniques: number;
  clonesCount: number;
  clonesUniques: number;
}

export interface AuthenticityTrafficReferrerItem {
  repoSlug: string;
  referrer: string;
  viewsCount: number;
  viewsUniques: number;
  snapshotDate: string;
}

export interface AuthenticityPayload {
  projects: Array<{ id: string; slug: string; name: string }>;
  selectedProjectId: string;
  range: { from: string; to: string; days: number };
  config: AuthenticityStoredConfig;
  activeConfig: ProjectAuthenticityConfig;
  scopedManualLogs: AuthorDeductionManualLog[];
  report: AuthenticityReport;
  traffic: {
    repoSlugs: string[];
    hasToken: boolean;
    tokenSource: string;
    hasTrafficScope: boolean;
    connectedLogin: string | null;
    syncMeta: StoredTrafficSyncMeta | null;
    daily: AuthenticityTrafficDailyPoint[];
    referrers: AuthenticityTrafficReferrerItem[];
    summary: {
      archivedDays: number;
      totalViewsCount: number;
      totalViewsUniques: number;
      totalClonesCount: number;
      totalClonesUniques: number;
    };
  };
}

export async function getAuthenticityData(opts: {
  projectId?: string;
  days?: number;
  presetOverride?: AuthenticityPreset;
}): Promise<AuthenticityPayload> {
  await ensureSchema();
  const safeDays = Math.min(730, Math.max(30, Math.round(opts.days ?? 90)));
  const endDate = utcDaysAgo(1);
  const startDate = addUtcDays(endDate, -(safeDays - 1));

  const [allProjects, allTargets, storedConfig, tokenInfo, profile, syncMeta] =
    await Promise.all([
      db.select().from(projects).orderBy(asc(projects.sortOrder), asc(projects.name)),
      db.select().from(targets),
      getAuthenticityConfig(),
      getEffectiveGithubTokenInfo(),
      getGitHubAccountProfile(),
      getStoredTrafficSyncMeta(),
    ]);

  const selectedProject = opts.projectId
    ? allProjects.find((p) => p.id === opts.projectId) ?? null
    : null;
  const selectedProjectId = selectedProject?.id ?? '';
  const scopeKey = selectedProjectId || '__all__';

  const scopedProjects = selectedProject ? [selectedProject] : allProjects;
  const scopedTargets = selectedProject
    ? allTargets.filter((t) => t.projectId === selectedProject.id)
    : allTargets;

  const countedTargetMap = new Map<string, string>();
  const countedIds: string[] = [];
  const allScopedIds: string[] = [];
  for (const t of scopedTargets) {
    allScopedIds.push(t.id);
    if (t.countsTowardTotal) {
      countedIds.push(t.id);
      countedTargetMap.set(t.id, t.platform);
    }
  }

  const { allSlugs: scopedRepoSlugs } = extractScopedRepoSlugs(
    scopedProjects,
    scopedTargets
  );

  const [metricRows, releaseRows, annotationRows, starRows, trafficDailyRows, trafficRefRows] =
    await Promise.all([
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
      allScopedIds.length > 0
        ? db
            .select()
            .from(releaseEvents)
            .where(
              and(
                inArray(releaseEvents.targetId, allScopedIds),
                gte(releaseEvents.publishedDate, addUtcDays(startDate, -2)),
                lte(releaseEvents.publishedDate, endDate)
              )
            )
            .orderBy(desc(releaseEvents.publishedDate))
        : Promise.resolve([]),
      selectedProject
        ? db
            .select()
            .from(growthAnnotations)
            .where(
              or(
                eq(growthAnnotations.projectId, selectedProject.id),
                isNull(growthAnnotations.projectId)
              )
            )
            .orderBy(desc(growthAnnotations.eventDate))
        : db.select().from(growthAnnotations).orderBy(desc(growthAnnotations.eventDate)),
      scopedRepoSlugs.length > 0
        ? db
            .select()
            .from(starSnapshots)
            .where(inArray(starSnapshots.repoSlug, scopedRepoSlugs))
            .orderBy(asc(starSnapshots.metricDate))
        : Promise.resolve([]),
      scopedRepoSlugs.length > 0
        ? db
            .select()
            .from(githubTrafficDaily)
            .where(
              and(
                inArray(githubTrafficDaily.repoSlug, scopedRepoSlugs),
                gte(githubTrafficDaily.metricDate, startDate)
              )
            )
            .orderBy(asc(githubTrafficDaily.metricDate))
        : Promise.resolve([]),
      scopedRepoSlugs.length > 0
        ? db
            .select()
            .from(githubTrafficReferrers)
            .where(inArray(githubTrafficReferrers.repoSlug, scopedRepoSlugs))
            .orderBy(desc(githubTrafficReferrers.viewsUniques))
        : Promise.resolve([]),
    ]);

  // Aggregate daily downloads by UTC date & platform
  const byDate = new Map<string, DailyChannelRow>();
  for (const m of metricRows) {
    const plat = countedTargetMap.get(m.targetId);
    if (!plat) continue;
    const row = byDate.get(m.metricDate) ?? {
      date: m.metricDate,
      npm: 0,
      npmmirror: 0,
      github_release: 0,
      vscode: 0,
      openvsx: 0,
    };
    const val = Math.max(0, m.dailyDownloads);
    if (plat === 'npm') row.npm += val;
    else if (plat === 'npmmirror') row.npmmirror += val;
    else if (plat === 'github_release') row.github_release += val;
    else if (plat === 'vscode') row.vscode += val;
    else if (plat === 'openvsx') row.openvsx += val;
    byDate.set(m.metricDate, row);
  }
  const dailyRows = Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  // Deduplicated Stars across scoped repos
  const starInputs: RepoStarInput[] = [];
  const latestStarByRepo = new Map<string, (typeof starRows)[number]>();
  for (const s of starRows) {
    latestStarByRepo.set(s.repoSlug.toLowerCase(), s);
  }
  for (const [slug, snap] of latestStarByRepo.entries()) {
    starInputs.push({
      repoSlug: slug,
      stars: snap.stars,
      source: snap.source === 'dsh_catalog' ? 'dsh_catalog' : 'github_api',
    });
  }
  for (const t of scopedTargets) {
    if (
      (t.platform === 'github_release' || t.platform === 'dsh_market') &&
      t.latestStars !== null &&
      t.identifier.includes('/')
    ) {
      starInputs.push({
        repoSlug: t.identifier.toLowerCase(),
        stars: t.latestStars,
        source: t.platform === 'github_release' ? 'github_api' : 'dsh_catalog',
      });
    }
  }
  const { totalStars } = deduplicateAndSumRepoStars(starInputs);

  // Aggregate GitHub Traffic by date across scoped repos
  const trafficByDate = new Map<string, AuthenticityTrafficDailyPoint>();
  for (const tr of trafficDailyRows) {
    const cur = trafficByDate.get(tr.metricDate) ?? {
      date: tr.metricDate,
      viewsCount: 0,
      viewsUniques: 0,
      clonesCount: 0,
      clonesUniques: 0,
    };
    cur.viewsCount += tr.viewsCount;
    cur.viewsUniques += tr.viewsUniques;
    cur.clonesCount += tr.clonesCount;
    cur.clonesUniques += tr.clonesUniques;
    trafficByDate.set(tr.metricDate, cur);
  }
  const trafficDaily = Array.from(trafficByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const trafficSummary = {
    archivedDays: trafficDaily.length,
    totalViewsCount: trafficDaily.reduce((s, d) => s + d.viewsCount, 0),
    totalViewsUniques: trafficDaily.reduce((s, d) => s + d.viewsUniques, 0),
    totalClonesCount: trafficDaily.reduce((s, d) => s + d.clonesCount, 0),
    totalClonesUniques: trafficDaily.reduce((s, d) => s + d.clonesUniques, 0),
  };

  const projConfigPatch = storedConfig.byProject[scopeKey] ?? {};
  const activeConfig: ProjectAuthenticityConfig = {
    preset:
      opts.presetOverride ??
      projConfigPatch.preset ??
      storedConfig.defaultPreset ??
      DEFAULT_PROJECT_AUTHENTICITY_CONFIG.preset,
    perReleaseNpm:
      projConfigPatch.perReleaseNpm ?? DEFAULT_PROJECT_AUTHENTICITY_CONFIG.perReleaseNpm,
    perReleaseMirror:
      projConfigPatch.perReleaseMirror ??
      DEFAULT_PROJECT_AUTHENTICITY_CONFIG.perReleaseMirror,
    perReleaseGithub:
      projConfigPatch.perReleaseGithub ??
      DEFAULT_PROJECT_AUTHENTICITY_CONFIG.perReleaseGithub,
  };

  const scopedManualLogs = storedConfig.manualLogs.filter((l) => {
    if (l.date < startDate || l.date > endDate) return false;
    if (!selectedProjectId) return true;
    return l.projectId === selectedProjectId || l.projectId === '';
  });

  const targetPlatformMap = new Map(scopedTargets.map((t) => [t.id, t.platform]));
  const report = computeAuthenticityReport({
    projectName: selectedProject ? selectedProject.name : '全部监控项目',
    preset: activeConfig.preset,
    dailyRows,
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
    totalStars,
    hasGitHubRepo: scopedRepoSlugs.length > 0,
    authorConfig: {
      perReleaseNpm: activeConfig.perReleaseNpm,
      perReleaseMirror: activeConfig.perReleaseMirror,
      perReleaseGithub: activeConfig.perReleaseGithub,
      manualLogs: scopedManualLogs,
    },
    trafficSummary: {
      totalViewsUniques: trafficSummary.totalViewsUniques,
      totalClonesUniques: trafficSummary.totalClonesUniques,
      archivedDays: trafficSummary.archivedDays,
    },
  });

  const scopes = profile?.scopes ?? [];
  const hasTrafficScope =
    Boolean(tokenInfo.token) &&
    (tokenInfo.source !== 'oauth_device' ||
      scopes.length === 0 ||
      scopes.includes('repo') ||
      scopes.includes('public_repo'));

  return {
    projects: allProjects.map((p) => ({ id: p.id, slug: p.slug, name: p.name })),
    selectedProjectId,
    range: { from: startDate, to: endDate, days: safeDays },
    config: storedConfig,
    activeConfig,
    scopedManualLogs,
    report,
    traffic: {
      repoSlugs: scopedRepoSlugs,
      hasToken: Boolean(tokenInfo.token),
      tokenSource: tokenInfo.source,
      hasTrafficScope,
      connectedLogin: profile?.login ?? null,
      syncMeta,
      daily: trafficDaily,
      referrers: trafficRefRows.slice(0, 12).map((r) => ({
        repoSlug: r.repoSlug,
        referrer: r.referrer,
        viewsCount: r.viewsCount,
        viewsUniques: r.viewsUniques,
        snapshotDate: r.snapshotDate,
      })),
      summary: trafficSummary,
    },
  };
}
