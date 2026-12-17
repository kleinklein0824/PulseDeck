import { getEffectiveGithubToken, getNetworkConfig, rewriteGithubApiUrl } from '@/lib/settings';
import { fetchWithRetry } from './http';
import type { CollectorContext } from './types';

export interface GitHubRateLimitSnapshot {
  limit: number;
  remaining: number;
  used: number;
  resetAtMs: number;
  authenticated: boolean;
  updatedAtMs: number;
}

const globalForRate = globalThis as unknown as {
  __ghRateLimit?: GitHubRateLimitSnapshot;
};

export function getGitHubRateLimitSnapshot(): GitHubRateLimitSnapshot | null {
  return globalForRate.__ghRateLimit ?? null;
}

function recordRateLimitFromHeaders(headers: Headers, authenticated: boolean) {
  const limit = Number(headers.get('x-ratelimit-limit'));
  const remaining = Number(headers.get('x-ratelimit-remaining'));
  const resetSec = Number(headers.get('x-ratelimit-reset'));
  const used = Number(headers.get('x-ratelimit-used') ?? 0);

  if (Number.isFinite(limit) && Number.isFinite(remaining)) {
    globalForRate.__ghRateLimit = {
      limit,
      remaining,
      used: Number.isFinite(used) ? used : Math.max(0, limit - remaining),
      resetAtMs: Number.isFinite(resetSec) ? resetSec * 1000 : Date.now() + 3600_000,
      authenticated,
      updatedAtMs: Date.now(),
    };
  }
}

export function normalizeGitHubRepoSlug(identifier: string): string {
  const cleaned = identifier
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
    .replace(/^git@github\.com:/i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length < 2) {
    throw new Error(`Invalid GitHub repository identifier "${identifier}". Expected "owner/repo".`);
  }
  return `${parts[0]}/${parts[1]}`;
}

export async function githubFetchJson<T>(
  url: string,
  ctx: CollectorContext = {},
  extraHeaders: Record<string, string> = {},
  timeoutMs = 15_000
): Promise<{ data: T; headers: Headers }> {
  const [token, netCfg] = await Promise.all([
    ctx.githubToken ? Promise.resolve(ctx.githubToken) : getEffectiveGithubToken(),
    getNetworkConfig(),
  ]);
  const targetUrl = rewriteGithubApiUrl(url, netCfg.githubApiBase);
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    ...extraHeaders,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetchWithRetry(targetUrl, {
    headers,
    signal: ctx.signal,
    timeoutMs,
  });

  recordRateLimitFromHeaders(res.headers, Boolean(token));
  const data = (await res.json()) as T;
  return { data, headers: res.headers };
}

export interface GitHubReleaseItem {
  tag_name: string;
  name?: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at?: string | null;
  html_url: string;
  body?: string | null;
  assets?: Array<{ name: string; download_count: number }>;
}

function parseNextLink(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const m = part.match(/<([^>]+)>;\s*rel="next"/i);
    if (m) return m[1];
  }
  return null;
}

/**
 * Fetches releases using dynamic Link-header pagination and caches per slug within the CollectorContext
 * so fetchDailySnapshot and fetchReleases share one network pass.
 */
export function fetchGitHubReleasesPaginated(
  slug: string,
  ctx: CollectorContext = {},
  maxPages = 15
): Promise<GitHubReleaseItem[]> {
  const normalized = normalizeGitHubRepoSlug(slug).toLowerCase();
  if (!ctx.githubReleasesCache) {
    ctx.githubReleasesCache = new Map();
  }

  const cached = ctx.githubReleasesCache.get(normalized);
  if (cached) {
    return cached as Promise<GitHubReleaseItem[]>;
  }

  const promise = (async () => {
    const all: GitHubReleaseItem[] = [];
    let nextUrl: string | null =
      `https://api.github.com/repos/${normalizeGitHubRepoSlug(slug)}/releases?per_page=100&page=1`;

    for (let page = 0; page < maxPages && nextUrl; page++) {
      const snap = getGitHubRateLimitSnapshot();
      if (snap && snap.remaining <= 3 && page > 0) {
        break;
      }
      const { data, headers } = await githubFetchJson<GitHubReleaseItem[]>(nextUrl, ctx);
      all.push(...data);
      if (data.length < 100) break;
      nextUrl = parseNextLink(headers.get('link'));
    }

    return all.filter((r) => !r.draft);
  })();

  ctx.githubReleasesCache.set(normalized, promise);
  return promise;
}
