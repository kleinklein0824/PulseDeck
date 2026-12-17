import { utcToday } from '../delta-engine';
import {
  fetchGitHubReleasesPaginated,
  githubFetchJson,
  normalizeGitHubRepoSlug,
} from '../github-client';
import type {
  CollectorAdapter,
  CollectorContext,
  ReleaseRecord,
  SnapshotReading,
  TargetMetadata,
} from '../types';

export interface GitHubRepoResponse {
  full_name: string;
  description?: string | null;
  html_url: string;
  stargazers_count?: number;
  forks_count?: number;
  subscribers_count?: number;
  open_issues_count?: number;
  pushed_at?: string | null;
  license?: { spdx_id?: string | null } | null;
  owner?: { avatar_url?: string };
}

export class GitHubReleaseAdapter implements CollectorAdapter {
  readonly platform = 'github_release' as const;
  readonly mode = 'snapshot' as const;
  readonly defaultCountsTowardTotal = true;

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const slug = normalizeGitHubRepoSlug(identifier);
    const { data: repo } = await githubFetchJson<GitHubRepoResponse>(
      `https://api.github.com/repos/${slug}`,
      ctx
    );

    const releases = await fetchGitHubReleasesPaginated(slug, ctx, 3).catch(() => []);
    const latestTag = releases[0]?.tag_name?.replace(/^v/i, '');

    return {
      identifier: repo.full_name,
      displayName: `GitHub Releases · ${repo.full_name}`,
      latestVersion: latestTag,
      iconUrl: repo.owner?.avatar_url,
      externalUrl: `${repo.html_url}/releases`,
      description: repo.description ?? undefined,
    };
  }

  async fetchDailySnapshot(identifier: string, ctx: CollectorContext): Promise<SnapshotReading> {
    const slug = normalizeGitHubRepoSlug(identifier);
    const [{ data: repo }, releases] = await Promise.all([
      githubFetchJson<GitHubRepoResponse>(`https://api.github.com/repos/${slug}`, ctx),
      fetchGitHubReleasesPaginated(slug, ctx),
    ]);

    let totalDownloads = 0;
    for (const rel of releases) {
      for (const asset of rel.assets ?? []) {
        totalDownloads += asset.download_count ?? 0;
      }
    }

    const latestTag = releases[0]?.tag_name?.replace(/^v/i, '');

    return {
      metricDate: utcToday(),
      cumulativeDownloads: totalDownloads,
      latestVersion: latestTag,
      iconUrl: repo.owner?.avatar_url,
      externalUrl: `${repo.html_url}/releases`,
      stars: repo.stargazers_count ?? null,
      forks: repo.forks_count ?? null,
      extraJson: {
        releaseCount: releases.length,
        latestTag: releases[0]?.tag_name ?? null,
        watchers: repo.subscribers_count ?? null,
        openIssues: repo.open_issues_count ?? null,
        pushedAt: repo.pushed_at ?? null,
        license: repo.license?.spdx_id ?? null,
      },
    };
  }

  async fetchReleases(identifier: string, ctx: CollectorContext): Promise<ReleaseRecord[]> {
    const slug = normalizeGitHubRepoSlug(identifier);
    const releases = await fetchGitHubReleasesPaginated(slug, ctx);
    return releases
      .filter((r) => Boolean(r.published_at))
      .map((r) => {
        const publishedAt = Date.parse(r.published_at!);
        return {
          version: r.tag_name.replace(/^v/i, ''),
          tagName: r.tag_name,
          publishedDate: r.published_at!.slice(0, 10),
          publishedAt,
          releaseUrl: r.html_url,
          isPrerelease: r.prerelease,
          notesSummary: r.body ? r.body.slice(0, 180) : undefined,
        };
      });
  }
}
