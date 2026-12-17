import { nanoid } from 'nanoid';
import { asc, eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { starSnapshots } from '@/db/schema';
import { utcToday } from './delta-engine';
import {
  getGitHubRateLimitSnapshot,
  githubFetchJson,
  normalizeGitHubRepoSlug,
} from './github-client';
import type { GitHubRepoResponse } from './adapters/github-release';
import type { CollectorContext } from './types';

interface StargazerEvent {
  starred_at: string;
}

/**
 * Computes evenly spaced page numbers (1..min(400, totalPages)) to sample a repo's real
 * GitHub Stargazers timeline within GitHub REST API's 400-page cap without exhausting quota.
 */
export function sampleStarPages(totalStars: number, maxSamples = 10): number[] {
  if (totalStars <= 0) return [];
  const perPage = 100;
  const maxAccessiblePages = Math.min(400, Math.ceil(totalStars / perPage));
  if (maxAccessiblePages <= maxSamples) {
    return Array.from({ length: maxAccessiblePages }, (_, i) => i + 1);
  }
  const pages = new Set<number>([1, maxAccessiblePages]);
  const step = (maxAccessiblePages - 1) / (maxSamples - 1);
  for (let i = 1; i < maxSamples - 1; i++) {
    pages.add(Math.round(1 + i * step));
  }
  return Array.from(pages).sort((a, b) => a - b);
}

export interface StarSyncResult {
  repoSlug: string;
  stars: number;
  forks: number | null;
  watchers: number | null;
  openIssues: number | null;
  pointsUpserted: number;
}

/**
 * Fetches authoritative live GitHub repo stats (`stargazers_count`) and, when fewer than 3
 * historical snapshots exist, samples GitHub Stargazers timestamps (`starred_at`) to
 * bootstrap an authentic historical Star growth trajectory.
 */
export async function syncRepoStarHistory(
  rawRepoSlug: string,
  ctx: CollectorContext = {}
): Promise<StarSyncResult> {
  await ensureSchema();
  const canonicalSlug = normalizeGitHubRepoSlug(rawRepoSlug);
  const repoKey = canonicalSlug.toLowerCase();
  const today = utcToday();

  const { data: repo } = await githubFetchJson<GitHubRepoResponse>(
    `https://api.github.com/repos/${canonicalSlug}`,
    ctx
  );

  const liveStars = repo.stargazers_count ?? 0;
  const forks = repo.forks_count ?? null;
  const watchers = repo.subscribers_count ?? null;
  const openIssues = repo.open_issues_count ?? null;

  const existing = await db
    .select()
    .from(starSnapshots)
    .where(eq(starSnapshots.repoSlug, repoKey))
    .orderBy(asc(starSnapshots.metricDate));

  let upserted = 0;

  if (existing.length < 3 && liveStars > 0) {
    const pages = sampleStarPages(liveStars, 10);
    const rate = getGitHubRateLimitSnapshot();
    const canSample = !rate || rate.remaining > pages.length + 4;

    if (canSample) {
      for (const page of pages) {
        try {
          const { data: events } = await githubFetchJson<StargazerEvent[]>(
            `https://api.github.com/repos/${canonicalSlug}/stargazers?per_page=100&page=${page}`,
            ctx,
            { Accept: 'application/vnd.github.star+json' },
            10_000
          );

          if (events.length === 0) continue;

          // Record first star on the page
          const firstDate = events[0].starred_at?.slice(0, 10);
          const firstRank = (page - 1) * 100 + 1;
          if (firstDate && firstDate < today) {
            await db
              .insert(starSnapshots)
              .values({
                id: nanoid(),
                repoSlug: repoKey,
                metricDate: firstDate,
                stars: Math.min(liveStars, firstRank),
                source: 'github_stargazers_api',
                isSampled: true,
                capturedAt: new Date(),
              })
              .onConflictDoNothing();
            upserted++;
          }

          // For small repos or final page, also capture last star date on that page
          if (events.length > 1 && (pages.length <= 5 || page === pages[pages.length - 1])) {
            const lastIdx = events.length - 1;
            const lastDate = events[lastIdx].starred_at?.slice(0, 10);
            const lastRank = (page - 1) * 100 + events.length;
            if (lastDate && lastDate < today && lastDate !== firstDate) {
              await db
                .insert(starSnapshots)
                .values({
                  id: nanoid(),
                  repoSlug: repoKey,
                  metricDate: lastDate,
                  stars: Math.min(liveStars, lastRank),
                  source: 'github_stargazers_api',
                  isSampled: true,
                  capturedAt: new Date(),
                })
                .onConflictDoNothing();
              upserted++;
            }
          }
        } catch {
          // Stop sampling gracefully if rate-limited or stargazers disabled
          break;
        }
      }
    }
  }

  // Always anchor today's authoritative live stargazers_count
  await db
    .insert(starSnapshots)
    .values({
      id: nanoid(),
      repoSlug: repoKey,
      metricDate: today,
      stars: liveStars,
      forks,
      openIssues,
      watchers,
      source: 'github_api',
      isSampled: false,
      capturedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [starSnapshots.repoSlug, starSnapshots.metricDate],
      set: {
        stars: liveStars,
        forks,
        openIssues,
        watchers,
        source: 'github_api',
        isSampled: false,
        capturedAt: new Date(),
      },
    });
  upserted++;

  return {
    repoSlug: repoKey,
    stars: liveStars,
    forks,
    watchers,
    openIssues,
    pointsUpserted: upserted,
  };
}
