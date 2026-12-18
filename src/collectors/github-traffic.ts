import { nanoid } from 'nanoid';
import { db, ensureSchema } from '@/db';
import { githubTrafficDaily, githubTrafficReferrers, projects, targets } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { getGitHubAccountProfile } from '@/lib/github-oauth';
import { getEffectiveGithubTokenInfo, getSetting, setSetting } from '@/lib/settings';
import { utcToday } from './delta-engine';
import { githubFetchJson, normalizeGitHubRepoSlug } from './github-client';
import { HttpError } from './http';
import type { CollectorContext } from './types';

export const GITHUB_TRAFFIC_SYNC_META_KEY = 'github_traffic_sync_meta';

interface GitHubTrafficViewsApi {
  count?: number;
  uniques?: number;
  views?: Array<{ timestamp: string; count: number; uniques: number }>;
}

interface GitHubTrafficClonesApi {
  count?: number;
  uniques?: number;
  clones?: Array<{ timestamp: string; count: number; uniques: number }>;
}

interface GitHubTrafficReferrerApi {
  referrer?: string;
  count?: number;
  uniques?: number;
}

export type TrafficSyncStatus = 'synced' | 'no_token' | 'forbidden' | 'not_found' | 'error';

export interface RepoTrafficSyncResult {
  repoSlug: string;
  status: TrafficSyncStatus;
  missingScope?: boolean;
  message: string;
  daysUpserted: number;
  referrersUpserted: number;
  syncedAtMs: number;
}

export interface StoredTrafficSyncMeta {
  lastSyncedAtMs: number;
  repos: Record<
    string,
    {
      status: TrafficSyncStatus;
      missingScope?: boolean;
      message: string;
      lastSyncedAtMs: number;
    }
  >;
}

export async function getStoredTrafficSyncMeta(): Promise<StoredTrafficSyncMeta | null> {
  const raw = await getSetting(GITHUB_TRAFFIC_SYNC_META_KEY).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredTrafficSyncMeta;
  } catch {
    return null;
  }
}

async function saveStoredTrafficSyncMeta(results: RepoTrafficSyncResult[]): Promise<void> {
  const existing = (await getStoredTrafficSyncMeta()) ?? {
    lastSyncedAtMs: Date.now(),
    repos: {},
  };
  const now = Date.now();
  const nextRepos = { ...existing.repos };
  for (const r of results) {
    nextRepos[r.repoSlug] = {
      status: r.status,
      missingScope: r.missingScope,
      message: r.message,
      lastSyncedAtMs: r.syncedAtMs,
    };
  }
  await setSetting(
    GITHUB_TRAFFIC_SYNC_META_KEY,
    JSON.stringify({
      lastSyncedAtMs: now,
      repos: nextRepos,
    } satisfies StoredTrafficSyncMeta)
  );
}

/**
 * Fetches GitHub 14-day traffic views, clones, and referrers for a repository
 * and upserts them into local SQLite for permanent retention beyond 14 days.
 */
export async function syncGitHubRepoTraffic(
  rawSlug: string,
  ctx: CollectorContext = {}
): Promise<RepoTrafficSyncResult> {
  const syncedAtMs = Date.now();
  let repoSlug: string;
  try {
    repoSlug = normalizeGitHubRepoSlug(rawSlug).toLowerCase();
  } catch (err) {
    return {
      repoSlug: rawSlug.trim().toLowerCase(),
      status: 'error',
      message: err instanceof Error ? err.message : '无效的 GitHub 仓库标识',
      daysUpserted: 0,
      referrersUpserted: 0,
      syncedAtMs,
    };
  }

  const [tokenInfo, profile] = await Promise.all([
    ctx.githubToken
      ? Promise.resolve({ token: ctx.githubToken, source: 'oauth_device' as const })
      : getEffectiveGithubTokenInfo(),
    getGitHubAccountProfile(),
  ]);

  if (!tokenInfo.token) {
    return {
      repoSlug,
      status: 'no_token',
      missingScope: true,
      message: '尚未连接 GitHub 账号或配置 Token',
      daysUpserted: 0,
      referrersUpserted: 0,
      syncedAtMs,
    };
  }

  const scopes = profile?.scopes ?? [];
  const hasKnownOauthScopes = tokenInfo.source === 'oauth_device' && scopes.length > 0;
  const hasTrafficScope =
    !hasKnownOauthScopes || scopes.includes('repo') || scopes.includes('public_repo');

  try {
    const authCtx: CollectorContext = { ...ctx, githubToken: tokenInfo.token };
    const [viewsRes, clonesRes, referrersRes] = await Promise.all([
      githubFetchJson<GitHubTrafficViewsApi>(
        `https://api.github.com/repos/${repoSlug}/traffic/views?per=day`,
        authCtx
      ),
      githubFetchJson<GitHubTrafficClonesApi>(
        `https://api.github.com/repos/${repoSlug}/traffic/clones?per=day`,
        authCtx
      ),
      githubFetchJson<GitHubTrafficReferrerApi[]>(
        `https://api.github.com/repos/${repoSlug}/traffic/popular/referrers`,
        authCtx
      ),
    ]);

    await ensureSchema();

    const byDate = new Map<
      string,
      { viewsCount: number; viewsUniques: number; clonesCount: number; clonesUniques: number }
    >();

    for (const v of viewsRes.data.views ?? []) {
      const d = v.timestamp?.slice(0, 10);
      if (!d) continue;
      const cur = byDate.get(d) ?? {
        viewsCount: 0,
        viewsUniques: 0,
        clonesCount: 0,
        clonesUniques: 0,
      };
      cur.viewsCount = Math.max(0, Math.round(v.count ?? 0));
      cur.viewsUniques = Math.max(0, Math.round(v.uniques ?? 0));
      byDate.set(d, cur);
    }

    for (const c of clonesRes.data.clones ?? []) {
      const d = c.timestamp?.slice(0, 10);
      if (!d) continue;
      const cur = byDate.get(d) ?? {
        viewsCount: 0,
        viewsUniques: 0,
        clonesCount: 0,
        clonesUniques: 0,
      };
      cur.clonesCount = Math.max(0, Math.round(c.count ?? 0));
      cur.clonesUniques = Math.max(0, Math.round(c.uniques ?? 0));
      byDate.set(d, cur);
    }

    const now = new Date();
    let daysUpserted = 0;
    for (const [metricDate, vals] of byDate.entries()) {
      await db
        .insert(githubTrafficDaily)
        .values({
          id: nanoid(),
          repoSlug,
          metricDate,
          viewsCount: vals.viewsCount,
          viewsUniques: vals.viewsUniques,
          clonesCount: vals.clonesCount,
          clonesUniques: vals.clonesUniques,
          capturedAt: now,
        })
        .onConflictDoUpdate({
          target: [githubTrafficDaily.repoSlug, githubTrafficDaily.metricDate],
          set: {
            viewsCount: vals.viewsCount,
            viewsUniques: vals.viewsUniques,
            clonesCount: vals.clonesCount,
            clonesUniques: vals.clonesUniques,
            capturedAt: now,
          },
        });
      daysUpserted += 1;
    }

    const snapshotDate = utcToday(now);
    let referrersUpserted = 0;
    for (const ref of referrersRes.data ?? []) {
      const source = ref.referrer?.trim();
      if (!source) continue;
      await db
        .insert(githubTrafficReferrers)
        .values({
          id: nanoid(),
          repoSlug,
          referrer: source,
          viewsCount: Math.max(0, Math.round(ref.count ?? 0)),
          viewsUniques: Math.max(0, Math.round(ref.uniques ?? 0)),
          snapshotDate,
          capturedAt: now,
        })
        .onConflictDoUpdate({
          target: [githubTrafficReferrers.repoSlug, githubTrafficReferrers.referrer],
          set: {
            viewsCount: Math.max(0, Math.round(ref.count ?? 0)),
            viewsUniques: Math.max(0, Math.round(ref.uniques ?? 0)),
            snapshotDate,
            capturedAt: now,
          },
        });
      referrersUpserted += 1;
    }

    return {
      repoSlug,
      status: 'synced',
      message: `已归档 ${daysUpserted} 天独立访客/克隆记录`,
      daysUpserted,
      referrersUpserted,
      syncedAtMs,
    };
  } catch (err) {
    if (err instanceof HttpError) {
      if (err.status === 403) {
        return {
          repoSlug,
          status: 'forbidden',
          missingScope: !hasTrafficScope,
          message: !hasTrafficScope
            ? '当前授权缺少 public_repo / repo 作用域，请重新授权以读取公开仓库独立流量'
            : '仅拥有该仓库 Push 权限的维护者可读取 GitHub Traffic 数据',
          daysUpserted: 0,
          referrersUpserted: 0,
          syncedAtMs,
        };
      }
      if (err.status === 404) {
        return {
          repoSlug,
          status: 'not_found',
          message: '仓库不存在或无访问权限',
          daysUpserted: 0,
          referrersUpserted: 0,
          syncedAtMs,
        };
      }
    }

    return {
      repoSlug,
      status: 'error',
      message: err instanceof Error ? err.message : 'GitHub Traffic 请求失败',
      daysUpserted: 0,
      referrersUpserted: 0,
      syncedAtMs,
    };
  }
}

export function extractScopedRepoSlugs(
  projectRows: Array<{ id: string; repoUrl: string | null }>,
  targetRows: Array<{ projectId: string; platform: string; identifier: string }>
): {
  allSlugs: string[];
  byProjectId: Map<string, string[]>;
} {
  const byProjectSet = new Map<string, Set<string>>();
  const allSet = new Set<string>();

  const addSlug = (projectId: string, raw: string) => {
    try {
      const slug = normalizeGitHubRepoSlug(raw).toLowerCase();
      allSet.add(slug);
      const set = byProjectSet.get(projectId) ?? new Set<string>();
      set.add(slug);
      byProjectSet.set(projectId, set);
    } catch {
      // ignore non-GitHub identifiers
    }
  };

  for (const p of projectRows) {
    if (p.repoUrl && p.repoUrl.includes('github.com/')) {
      addSlug(p.id, p.repoUrl);
    }
  }

  for (const t of targetRows) {
    if (
      (t.platform === 'github_release' || t.platform === 'dsh_market') &&
      t.identifier.includes('/')
    ) {
      addSlug(t.projectId, t.identifier);
    }
  }

  const byProjectId = new Map<string, string[]>();
  for (const [pid, set] of byProjectSet.entries()) {
    byProjectId.set(pid, Array.from(set));
  }

  return {
    allSlugs: Array.from(allSet),
    byProjectId,
  };
}

export async function syncTrafficForScope(projectId?: string): Promise<{
  results: RepoTrafficSyncResult[];
  syncedRepos: number;
  totalDaysUpserted: number;
}> {
  await ensureSchema();

  const [projectRows, targetRows] = await Promise.all([
    projectId
      ? db.select().from(projects).where(eq(projects.id, projectId))
      : db.select().from(projects),
    projectId
      ? db.select().from(targets).where(eq(targets.projectId, projectId))
      : db.select().from(targets),
  ]);

  const { allSlugs } = extractScopedRepoSlugs(projectRows, targetRows);
  const results: RepoTrafficSyncResult[] = [];

  for (const slug of allSlugs) {
    const res = await syncGitHubRepoTraffic(slug);
    results.push(res);
  }

  if (results.length > 0) {
    await saveStoredTrafficSyncMeta(results);
  }

  return {
    results,
    syncedRepos: results.filter((r) => r.status === 'synced').length,
    totalDaysUpserted: results.reduce((s, r) => s + r.daysUpserted, 0),
  };
}
