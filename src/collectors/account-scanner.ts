import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import {
  type AccountDiscoveryHandles,
  type AccountScanDigest,
  getAccountDiscoveryHandles,
  getAccountScanDigest,
  getGitHubAccountProfile,
  saveAccountScanDigest,
} from '@/lib/github-oauth';
import { getEffectiveGithubToken, getNetworkConfig, rewriteGithubApiUrl } from '@/lib/settings';
import { loadDshMarketCatalog } from './catalog-cache';
import { fetchGitHubReleasesPaginated, githubFetchJson, normalizeGitHubRepoSlug } from './github-client';
import { fetchJsonWithRetry, fetchWithRetry } from './http';
import { getAdapter } from './registry';
import type { CollectorContext, DshCatalogEntry, DshCatalogIndex, PlatformType } from './types';

export interface PackageJsonSignals {
  npmName?: string;
  isPrivate: boolean;
  description?: string;
  homepage?: string;
  vscodeExtensionId?: string;
}

export interface ScannedGitHubRepo {
  repoSlug: string;
  name: string;
  description?: string;
  stars: number;
  forks: number;
  url: string;
  homepageUrl?: string;
  avatarUrl?: string;
  isPrivate: boolean;
  isArchived: boolean;
  pushedAt?: string;
  releaseCount: number;
  latestReleaseTag?: string;
  packageJsonText?: string | null;
}

export interface ScannedNpmPackage {
  name: string;
  version?: string;
  description?: string;
  homepage?: string;
  repoSlug?: string | null;
  confirmedOnNpm: boolean;
}

export interface ScannedExtensionItem {
  platform: 'vscode' | 'openvsx';
  id: string;
  displayName?: string;
  version?: string;
  iconUrl?: string;
  externalUrl?: string;
  repoSlug?: string | null;
}

export type AccountProjectCategory =
  | 'recommended'
  | 'append_targets'
  | 'github_only'
  | 'already_monitored';

export interface AccountDiscoveredTarget {
  platform: PlatformType;
  identifier: string;
  displayName: string;
  countsTowardTotal: boolean;
  latestVersion?: string;
  externalUrl?: string;
  iconUrl?: string;
  previewNote: string;
  alreadyMonitored: boolean;
  isNewSinceLastScan: boolean;
}

export interface AccountDiscoveredProject {
  key: string;
  category: AccountProjectCategory;
  name: string;
  slug: string;
  description?: string;
  repoSlug?: string;
  repoUrl?: string;
  homepageUrl?: string;
  iconUrl?: string;
  stars: number;
  isPrivate: boolean;
  isArchived: boolean;
  pushedAt?: string;
  existingProject?: {
    id: string;
    slug: string;
    name: string;
  };
  dshCatalogMatch?: {
    name: string;
    marketRank: number | null;
    downloads30d: number | null;
  };
  targets: AccountDiscoveredTarget[];
  newTargetCount: number;
}

export interface AccountScanOptions {
  includePrivateRepos?: boolean;
  includeOrgs?: boolean;
  includeArchived?: boolean;
  npmUsername?: string;
  vscodePublisher?: string;
  openvsxNamespace?: string;
}

export interface AccountScanResult {
  scannedAtMs: number;
  accountLogin: string | null;
  handlesUsed: AccountDiscoveryHandles;
  warnings: string[];
  stats: {
    reposScanned: number;
    npmPackagesFound: number;
    extensionsFound: number;
    recommendedCount: number;
    appendCount: number;
    githubOnlyCount: number;
    alreadyMonitoredCount: number;
  };
  newlyDiscoveredCount: number;
  projects: AccountDiscoveredProject[];
}

function toSlug(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/^@/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'project'
  );
}

export function extractGitHubRepoSlugFromUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;

  const shorthand = trimmed.match(/^github:([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git|[/?#]|$)/i);
  if (shorthand) {
    return shorthand[1].replace(/\.git$/i, '');
  }

  const m = trimmed.match(
    /github\.com[:/]([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git|[/?#]|$)/i
  );
  if (!m) return null;
  return m[1].replace(/\.git$/i, '');
}

export function parsePackageJsonSignals(rawText?: string | null): PackageJsonSignals {
  if (!rawText || typeof rawText !== 'string') {
    return { isPrivate: false };
  }
  try {
    const pkg = JSON.parse(rawText) as {
      name?: unknown;
      private?: unknown;
      description?: unknown;
      homepage?: unknown;
      publisher?: unknown;
      engines?: Record<string, unknown>;
    };
    const isPrivate = pkg.private === true;
    const rawName = typeof pkg.name === 'string' ? pkg.name.trim() : '';
    const rawPub = typeof pkg.publisher === 'string' ? pkg.publisher.trim() : '';
    const hasVscodeEngine = Boolean(
      pkg.engines && typeof pkg.engines === 'object' && 'vscode' in pkg.engines
    );
    const vscodeExtensionId =
      hasVscodeEngine && rawPub && rawName ? `${rawPub}.${rawName}` : undefined;
    const npmName = !isPrivate && !hasVscodeEngine && rawName ? rawName : undefined;

    return {
      npmName,
      isPrivate,
      description: typeof pkg.description === 'string' ? pkg.description.trim() : undefined,
      homepage: typeof pkg.homepage === 'string' ? pkg.homepage.trim() : undefined,
      vscodeExtensionId,
    };
  } catch {
    return { isPrivate: false };
  }
}

export function computeNewAssetDiff(
  discoveredKeys: string[],
  previousDigest: AccountScanDigest | null
): { newlyDiscoveredKeys: string[]; newlyDiscoveredCount: number } {
  const uniqueKeys = Array.from(new Set(discoveredKeys.map((k) => k.toLowerCase()))).sort();
  if (!previousDigest) {
    return {
      newlyDiscoveredKeys: uniqueKeys,
      newlyDiscoveredCount: uniqueKeys.length,
    };
  }
  const prevSet = new Set(previousDigest.knownTargetKeys.map((k) => k.toLowerCase()));
  const newlyDiscoveredKeys = uniqueKeys.filter((k) => !prevSet.has(k));
  return {
    newlyDiscoveredKeys,
    newlyDiscoveredCount: newlyDiscoveredKeys.length,
  };
}

export interface ClusterDiscoveredInput {
  repos: ScannedGitHubRepo[];
  npmPackages: ScannedNpmPackage[];
  extensions: ScannedExtensionItem[];
  dshCatalog?: DshCatalogIndex | null;
  existingProjects: Array<{
    id: string;
    slug: string;
    name: string;
    repoUrl: string | null;
  }>;
  existingTargets: Array<{
    projectId: string;
    platform: string;
    identifier: string;
  }>;
  previousKnownKeys?: Set<string>;
}

const PLATFORM_ORDER: PlatformType[] = [
  'npm',
  'npmmirror',
  'github_release',
  'vscode',
  'openvsx',
  'dsh_market',
];

export function clusterDiscoveredAssets(
  input: ClusterDiscoveredInput
): AccountDiscoveredProject[] {
  const prevKnown = input.previousKnownKeys ?? new Set<string>();

  const existingTargetKeysByProj = new Map<string, Set<string>>();
  const existingProjByTargetKey = new Map<string, (typeof input.existingProjects)[number]>();
  const existingProjById = new Map(input.existingProjects.map((p) => [p.id, p]));
  const existingProjBySlug = new Map(
    input.existingProjects.map((p) => [p.slug.toLowerCase(), p])
  );
  const existingProjByRepo = new Map<string, (typeof input.existingProjects)[number]>();

  for (const p of input.existingProjects) {
    const slug = extractGitHubRepoSlugFromUrl(p.repoUrl);
    if (slug) {
      existingProjByRepo.set(slug.toLowerCase(), p);
    }
  }
  for (const t of input.existingTargets) {
    const key = `${t.platform}:${t.identifier.toLowerCase()}`;
    const set = existingTargetKeysByProj.get(t.projectId) ?? new Set<string>();
    set.add(key);
    existingTargetKeysByProj.set(t.projectId, set);
    const proj = existingProjById.get(t.projectId);
    if (proj) {
      existingProjByTargetKey.set(key, proj);
    }
  }

  interface Bucket {
    key: string;
    repo?: ScannedGitHubRepo;
    npmList: ScannedNpmPackage[];
    extList: ScannedExtensionItem[];
    dshMatch?: DshCatalogEntry;
  }

  const buckets = new Map<string, Bucket>();
  const ensureBucket = (key: string): Bucket => {
    let b = buckets.get(key);
    if (!b) {
      b = { key, npmList: [], extList: [] };
      buckets.set(key, b);
    }
    return b;
  };

  for (const repo of input.repos) {
    const b = ensureBucket(`repo:${repo.repoSlug.toLowerCase()}`);
    b.repo = repo;
  }

  for (const pkg of input.npmPackages) {
    if (!pkg.confirmedOnNpm) continue;
    const key = pkg.repoSlug
      ? `repo:${pkg.repoSlug.toLowerCase()}`
      : `npm:${pkg.name.toLowerCase()}`;
    const b = ensureBucket(key);
    if (!b.npmList.some((p) => p.name.toLowerCase() === pkg.name.toLowerCase())) {
      b.npmList.push(pkg);
    }
  }

  for (const ext of input.extensions) {
    const key = ext.repoSlug
      ? `repo:${ext.repoSlug.toLowerCase()}`
      : `ext:${ext.id.toLowerCase()}`;
    const b = ensureBucket(key);
    if (
      !b.extList.some(
        (e) => e.platform === ext.platform && e.id.toLowerCase() === ext.id.toLowerCase()
      )
    ) {
      b.extList.push(ext);
    }
  }

  const projectsOut: AccountDiscoveredProject[] = [];

  for (const b of buckets.values()) {
    const rawTargets: Array<Omit<AccountDiscoveredTarget, 'alreadyMonitored' | 'isNewSinceLastScan'>> = [];
    const seenTargetKeys = new Set<string>();

    const pushTarget = (
      item: Omit<AccountDiscoveredTarget, 'alreadyMonitored' | 'isNewSinceLastScan'>
    ) => {
      const tk = `${item.platform}:${item.identifier.toLowerCase()}`;
      if (seenTargetKeys.has(tk)) return;
      seenTargetKeys.add(tk);
      rawTargets.push(item);
    };

    for (const pkg of b.npmList) {
      pushTarget({
        platform: 'npm',
        identifier: pkg.name,
        displayName: `npm · ${pkg.name}`,
        countsTowardTotal: true,
        latestVersion: pkg.version,
        externalUrl: `https://www.npmjs.com/package/${pkg.name}`,
        previewNote: '官方 npm 日下载量 + 历史回溯 + 发版时间',
      });
      pushTarget({
        platform: 'npmmirror',
        identifier: pkg.name,
        displayName: `npmmirror · ${pkg.name}`,
        countsTowardTotal: true,
        latestVersion: pkg.version,
        externalUrl: `https://npmmirror.com/package/${pkg.name}`,
        previewNote: '中国区 npmmirror 镜像下载 + 分版本统计',
      });
    }

    if (b.repo) {
      pushTarget({
        platform: 'github_release',
        identifier: b.repo.repoSlug,
        displayName: `GitHub · ${b.repo.repoSlug}`,
        countsTowardTotal: true,
        latestVersion: b.repo.latestReleaseTag,
        externalUrl: b.repo.url,
        iconUrl: b.repo.avatarUrl,
        previewNote:
          b.repo.releaseCount > 0
            ? `GitHub Releases (${b.repo.releaseCount} 个版本) + ${b.repo.stars} Stars`
            : `GitHub 仓库监控 (${b.repo.stars} Stars / Forks 曲线)`,
      });
    }

    for (const ext of b.extList) {
      if (ext.platform === 'vscode') {
        pushTarget({
          platform: 'vscode',
          identifier: ext.id,
          displayName: ext.displayName || `VS Code · ${ext.id}`,
          countsTowardTotal: true,
          latestVersion: ext.version,
          externalUrl:
            ext.externalUrl ||
            `https://marketplace.visualstudio.com/items?itemName=${encodeURIComponent(ext.id)}`,
          iconUrl: ext.iconUrl,
          previewNote: 'VS Code Marketplace 安装量与评分快照',
        });
      } else {
        pushTarget({
          platform: 'openvsx',
          identifier: ext.id,
          displayName: ext.displayName || `Open VSX · ${ext.id}`,
          countsTowardTotal: true,
          latestVersion: ext.version,
          externalUrl:
            ext.externalUrl ||
            `https://open-vsx.org/extension/${ext.id.replace('.', '/')}`,
          iconUrl: ext.iconUrl,
          previewNote: 'Open VSX Registry 累计下载与评分快照',
        });
      }
    }

    if (input.dshCatalog) {
      let dshHit: DshCatalogEntry | undefined;
      if (b.repo) {
        dshHit = input.dshCatalog.byRepo.get(b.repo.repoSlug.toLowerCase());
      }
      if (!dshHit) {
        for (const pkg of b.npmList) {
          dshHit = input.dshCatalog.byNpm.get(pkg.name.toLowerCase());
          if (dshHit) break;
        }
      }
      if (dshHit) {
        b.dshMatch = dshHit;
        pushTarget({
          platform: 'dsh_market',
          identifier: dshHit.repoKey || dshHit.name,
          displayName: `dsh-market · ${dshHit.name}`,
          countsTowardTotal: false,
          latestVersion: dshHit.version ?? undefined,
          externalUrl: dshHit.page ?? 'https://awesome-dsh-plugin.com',
          previewNote: `DSH 市场排名 #${dshHit.marketRank ?? '—'}（仅元数据对账，不重复计入总下载）`,
        });
      }
    }

    if (rawTargets.length === 0) continue;

    rawTargets.sort(
      (a, c) => PLATFORM_ORDER.indexOf(a.platform) - PLATFORM_ORDER.indexOf(c.platform)
    );

    const primaryName =
      b.dshMatch?.name ??
      b.repo?.name ??
      b.npmList[0]?.name ??
      b.extList[0]?.displayName?.replace(/^(VS Code|Open VSX) · /, '') ??
      b.extList[0]?.id ??
      'project';
    const suggestedSlug = toSlug(
      b.repo?.name ?? b.npmList[0]?.name ?? b.extList[0]?.id ?? primaryName
    );
    const repoSlug =
      b.repo?.repoSlug ?? b.npmList.find((p) => p.repoSlug)?.repoSlug ?? undefined;
    const repoUrl = b.repo?.url ?? (repoSlug ? `https://github.com/${repoSlug}` : undefined);

    let matchedExisting = repoSlug
      ? existingProjByRepo.get(repoSlug.toLowerCase())
      : undefined;
    if (!matchedExisting) {
      for (const rt of rawTargets) {
        matchedExisting = existingProjByTargetKey.get(
          `${rt.platform}:${rt.identifier.toLowerCase()}`
        );
        if (matchedExisting) break;
      }
    }
    if (!matchedExisting) {
      matchedExisting = existingProjBySlug.get(suggestedSlug);
    }

    const monitoredSet = matchedExisting
      ? existingTargetKeysByProj.get(matchedExisting.id) ?? new Set<string>()
      : new Set<string>();

    const finalTargets: AccountDiscoveredTarget[] = rawTargets.map((rt) => {
      const fullKey = `${rt.platform}:${rt.identifier.toLowerCase()}`;
      return {
        ...rt,
        alreadyMonitored: monitoredSet.has(fullKey),
        isNewSinceLastScan: prevKnown.size > 0 ? !prevKnown.has(fullKey) : true,
      };
    });

    const newTargetCount = finalTargets.filter((t) => !t.alreadyMonitored).length;
    const hasRegistryChannel =
      b.npmList.length > 0 || b.extList.length > 0 || Boolean(b.dshMatch);
    const hasReleases = Boolean(b.repo && b.repo.releaseCount > 0);
    const hasNotableStars = Boolean(b.repo && b.repo.stars >= 5);

    let category: AccountProjectCategory;
    if (matchedExisting) {
      category = newTargetCount > 0 ? 'append_targets' : 'already_monitored';
    } else if (hasRegistryChannel || hasReleases || hasNotableStars) {
      category = 'recommended';
    } else {
      category = 'github_only';
    }

    projectsOut.push({
      key: b.key,
      category,
      name: matchedExisting?.name ?? primaryName,
      slug: matchedExisting?.slug ?? suggestedSlug,
      description: b.repo?.description ?? b.npmList[0]?.description,
      repoSlug,
      repoUrl,
      homepageUrl: b.repo?.homepageUrl ?? b.npmList[0]?.homepage ?? b.dshMatch?.page ?? undefined,
      iconUrl: b.repo?.avatarUrl ?? b.extList.find((e) => e.iconUrl)?.iconUrl,
      stars: b.repo?.stars ?? 0,
      isPrivate: b.repo?.isPrivate ?? false,
      isArchived: b.repo?.isArchived ?? false,
      pushedAt: b.repo?.pushedAt,
      existingProject: matchedExisting
        ? {
            id: matchedExisting.id,
            slug: matchedExisting.slug,
            name: matchedExisting.name,
          }
        : undefined,
      dshCatalogMatch: b.dshMatch
        ? {
            name: b.dshMatch.name,
            marketRank: b.dshMatch.marketRank,
            downloads30d: b.dshMatch.downloads,
          }
        : undefined,
      targets: finalTargets,
      newTargetCount,
    });
  }

  const categoryRank: Record<AccountProjectCategory, number> = {
    recommended: 0,
    append_targets: 1,
    github_only: 2,
    already_monitored: 3,
  };

  projectsOut.sort((a, b) => {
    if (categoryRank[a.category] !== categoryRank[b.category]) {
      return categoryRank[a.category] - categoryRank[b.category];
    }
    if (b.targets.length !== a.targets.length) {
      return b.targets.length - a.targets.length;
    }
    if (b.stars !== a.stars) {
      return b.stars - a.stars;
    }
    return (b.pushedAt ?? '').localeCompare(a.pushedAt ?? '');
  });

  return projectsOut;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      results[current] = await worker(items[current]);
    }
  });
  await Promise.all(runners);
  return results;
}

interface GraphQLReposResponse {
  data?: {
    viewer?: {
      login?: string;
      repositories?: {
        pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
        nodes?: Array<{
          nameWithOwner?: string;
          name?: string;
          description?: string | null;
          stargazerCount?: number;
          forkCount?: number;
          url?: string;
          homepageUrl?: string | null;
          isPrivate?: boolean;
          isArchived?: boolean;
          pushedAt?: string;
          owner?: { avatarUrl?: string };
          releases?: {
            totalCount?: number;
            nodes?: Array<{ tagName?: string }>;
          };
          pkgJson?: { text?: string } | null;
        }>;
      };
    };
  };
  errors?: Array<{ message?: string }>;
}

interface RestRepoItem {
  full_name: string;
  name: string;
  description?: string | null;
  stargazers_count?: number;
  forks_count?: number;
  html_url?: string;
  homepage?: string | null;
  private?: boolean;
  archived?: boolean;
  fork?: boolean;
  pushed_at?: string;
  owner?: { avatar_url?: string };
}

async function fetchGitHubAccountRepos(
  ctx: CollectorContext,
  opts: { includePrivate: boolean; includeOrgs: boolean; includeArchived: boolean }
): Promise<{ login: string | null; repos: ScannedGitHubRepo[]; warning?: string }> {
  const token = ctx.githubToken;
  if (!token) {
    return { login: null, repos: [] };
  }

  const netCfg = await getNetworkConfig();
  const graphqlUrl = rewriteGithubApiUrl('https://api.github.com/graphql', netCfg.githubApiBase);
  const affiliations = opts.includeOrgs
    ? ['OWNER', 'ORGANIZATION_MEMBER']
    : ['OWNER'];

  const query = `
    query ScanAccountRepos($cursor: String, $affiliations: [RepositoryAffiliation!]) {
      viewer {
        login
        repositories(
          first: 50
          after: $cursor
          ownerAffiliations: $affiliations
          isFork: false
          orderBy: { field: PUSHED_AT, direction: DESC }
        ) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            nameWithOwner
            name
            description
            stargazerCount
            forkCount
            url
            homepageUrl
            isPrivate
            isArchived
            pushedAt
            owner {
              avatarUrl
            }
            releases(first: 1, orderBy: { field: CREATED_AT, direction: DESC }) {
              totalCount
              nodes {
                tagName
              }
            }
            pkgJson: object(expression: "HEAD:package.json") {
              ... on Blob {
                text
              }
            }
          }
        }
      }
    }
  `;

  try {
    const repos: ScannedGitHubRepo[] = [];
    let login: string | null = null;
    let cursor: string | null = null;

    for (let page = 0; page < 2; page++) {
      const res = await fetchWithRetry(graphqlUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          Accept: 'application/vnd.github+json',
        },
        body: JSON.stringify({
          query,
          variables: { cursor, affiliations },
        }),
        timeoutMs: 18_000,
        maxRetries: 1,
        signal: ctx.signal,
      });

      const json = (await res.json()) as GraphQLReposResponse;
      if (json.errors?.length && !json.data?.viewer) {
        throw new Error(json.errors[0]?.message || 'GraphQL query failed');
      }

      const viewer = json.data?.viewer;
      if (!viewer) break;
      login = viewer.login ?? login;

      for (const node of viewer.repositories?.nodes ?? []) {
        if (!node.nameWithOwner || !node.name) continue;
        if (!opts.includePrivate && node.isPrivate) continue;
        if (!opts.includeArchived && node.isArchived) continue;

        repos.push({
          repoSlug: node.nameWithOwner,
          name: node.name,
          description: node.description ?? undefined,
          stars: node.stargazerCount ?? 0,
          forks: node.forkCount ?? 0,
          url: node.url || `https://github.com/${node.nameWithOwner}`,
          homepageUrl: node.homepageUrl ?? undefined,
          avatarUrl: node.owner?.avatarUrl,
          isPrivate: Boolean(node.isPrivate),
          isArchived: Boolean(node.isArchived),
          pushedAt: node.pushedAt,
          releaseCount: node.releases?.totalCount ?? 0,
          latestReleaseTag: node.releases?.nodes?.[0]?.tagName,
          packageJsonText: node.pkgJson?.text ?? null,
        });
      }

      const pageInfo = viewer.repositories?.pageInfo;
      if (!pageInfo?.hasNextPage || !pageInfo.endCursor) break;
      cursor = pageInfo.endCursor;
    }

    return { login, repos };
  } catch (err) {
    // Fallback to REST /user/repos if GraphQL fails
    try {
      const restAff = opts.includeOrgs ? 'owner,organization_member' : 'owner';
      const { data: list } = await githubFetchJson<RestRepoItem[]>(
        `https://api.github.com/user/repos?per_page=80&sort=pushed&affiliation=${restAff}`,
        ctx
      );
      const filtered = list.filter(
        (r) =>
          !r.fork &&
          (opts.includePrivate || !r.private) &&
          (opts.includeArchived || !r.archived)
      );
      const repos: ScannedGitHubRepo[] = await runWithConcurrency(
        filtered.slice(0, 40),
        4,
        async (r) => {
          let pkgText: string | null = null;
          let relCount = 0;
          let latestTag: string | undefined;
          try {
            const pkgRes = await fetchWithRetry(
              `https://raw.githubusercontent.com/${r.full_name}/HEAD/package.json`,
              { timeoutMs: 4_000, maxRetries: 0, signal: ctx.signal }
            );
            pkgText = await pkgRes.text();
          } catch {
            // optional
          }
          try {
            const rels = await fetchGitHubReleasesPaginated(r.full_name, ctx, 1);
            relCount = rels.length;
            latestTag = rels[0]?.tag_name;
          } catch {
            // optional
          }
          return {
            repoSlug: r.full_name,
            name: r.name,
            description: r.description ?? undefined,
            stars: r.stargazers_count ?? 0,
            forks: r.forks_count ?? 0,
            url: r.html_url || `https://github.com/${r.full_name}`,
            homepageUrl: r.homepage ?? undefined,
            avatarUrl: r.owner?.avatar_url,
            isPrivate: Boolean(r.private),
            isArchived: Boolean(r.archived),
            pushedAt: r.pushed_at,
            releaseCount: relCount,
            latestReleaseTag: latestTag,
            packageJsonText: pkgText,
          };
        }
      );

      return {
        login: null,
        repos,
        warning: `GraphQL 降级至 REST 扫描 (${err instanceof Error ? err.message : 'fallback'})`,
      };
    } catch (restErr) {
      return {
        login: null,
        repos: [],
        warning: `GitHub 仓库扫描失败: ${restErr instanceof Error ? restErr.message : String(restErr)}`,
      };
    }
  }
}

interface NpmSearchResponse {
  objects?: Array<{
    package?: {
      name?: string;
      version?: string;
      description?: string;
      links?: {
        homepage?: string;
        repository?: string;
      };
    };
  }>;
}

async function fetchNpmMaintainerPackages(
  npmUsername: string,
  ctx: CollectorContext
): Promise<{ packages: ScannedNpmPackage[]; warning?: string }> {
  const user = npmUsername.trim();
  if (!user) return { packages: [] };

  try {
    const url = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(
      `maintainer:${user}`
    )}&size=250`;
    const data = await fetchJsonWithRetry<NpmSearchResponse>(url, {
      timeoutMs: 12_000,
      maxRetries: 1,
      signal: ctx.signal,
    });
    const packages: ScannedNpmPackage[] = [];
    for (const obj of data.objects ?? []) {
      const pkg = obj.package;
      if (!pkg?.name) continue;
      packages.push({
        name: pkg.name,
        version: pkg.version,
        description: pkg.description,
        homepage: pkg.links?.homepage,
        repoSlug: extractGitHubRepoSlugFromUrl(pkg.links?.repository),
        confirmedOnNpm: true,
      });
    }
    return { packages };
  } catch (err) {
    return {
      packages: [],
      warning: `npm 作者检索未完成 (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

interface VsCodeSearchResponse {
  results?: Array<{
    extensions?: Array<{
      extensionName?: string;
      displayName?: string;
      publisher?: { publisherName?: string };
      versions?: Array<{
        version?: string;
        files?: Array<{ assetType: string; source: string }>;
      }>;
    }>;
  }>;
}

async function fetchVSCodePublisherExtensions(
  publisher: string,
  ctx: CollectorContext
): Promise<{ extensions: ScannedExtensionItem[]; warning?: string }> {
  const pub = publisher.trim();
  if (!pub) return { extensions: [] };

  try {
    const res = await fetchJsonWithRetry<VsCodeSearchResponse>(
      'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json;api-version=7.1-preview.1',
        },
        body: JSON.stringify({
          filters: [
            {
              criteria: [{ filterType: 10, value: `publisher:"${pub}"` }],
              pageNumber: 1,
              pageSize: 50,
            },
          ],
          assetTypes: [],
          flags: 0x1 | 0x2 | 0x100,
        }),
        timeoutMs: 12_000,
        maxRetries: 1,
        signal: ctx.signal,
      }
    );

    const extensions: ScannedExtensionItem[] = [];
    for (const ext of res.results?.[0]?.extensions ?? []) {
      const actualPub = ext.publisher?.publisherName;
      if (!actualPub || actualPub.toLowerCase() !== pub.toLowerCase() || !ext.extensionName) {
        continue;
      }
      const id = `${actualPub}.${ext.extensionName}`;
      const latestVer = ext.versions?.[0];
      const iconFile = latestVer?.files?.find(
        (f) => f.assetType === 'Microsoft.VisualStudio.Services.Icons.Default'
      );
      extensions.push({
        platform: 'vscode',
        id,
        displayName: `VS Code · ${ext.displayName ?? id}`,
        version: latestVer?.version,
        iconUrl: iconFile?.source,
        externalUrl: `https://marketplace.visualstudio.com/items?itemName=${encodeURIComponent(id)}`,
      });
    }
    return { extensions };
  } catch (err) {
    return {
      extensions: [],
      warning: `VS Code Publisher 检索未完成 (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

interface OpenVSXNamespaceResponse {
  error?: string;
  name?: string;
  extensions?: Record<string, string>;
}

async function fetchOpenVsxNamespaceExtensions(
  namespace: string,
  ctx: CollectorContext
): Promise<{ extensions: ScannedExtensionItem[]; warning?: string }> {
  const ns = namespace.trim();
  if (!ns) return { extensions: [] };

  try {
    const data = await fetchJsonWithRetry<OpenVSXNamespaceResponse>(
      `https://open-vsx.org/api/${encodeURIComponent(ns)}`,
      {
        timeoutMs: 12_000,
        maxRetries: 1,
        signal: ctx.signal,
      }
    );
    if (data.error) {
      return { extensions: [], warning: `Open VSX: ${data.error}` };
    }
    const extKeys = Object.keys(data.extensions ?? {});
    const extensions: ScannedExtensionItem[] = extKeys.slice(0, 30).map((extName) => {
      const cleanName = extName.includes('.') ? extName : `${ns}.${extName}`;
      return {
        platform: 'openvsx',
        id: cleanName,
        displayName: `Open VSX · ${cleanName}`,
        externalUrl: `https://open-vsx.org/extension/${encodeURIComponent(ns)}/${encodeURIComponent(
          extName.includes('.') ? extName.split('.').slice(1).join('.') : extName
        )}`,
      };
    });
    return { extensions };
  } catch (err) {
    return {
      extensions: [],
      warning: `Open VSX Namespace 检索未完成 (${err instanceof Error ? err.message : String(err)})`,
    };
  }
}

export async function scanConnectedAccount(
  options: AccountScanOptions = {},
  ctx: CollectorContext = {}
): Promise<AccountScanResult> {
  await ensureSchema();

  const [savedProfile, savedHandles, prevDigest, effectiveToken] = await Promise.all([
    getGitHubAccountProfile(),
    getAccountDiscoveryHandles(),
    getAccountScanDigest(),
    ctx.githubToken ? Promise.resolve(ctx.githubToken) : getEffectiveGithubToken(),
  ]);

  const effectiveCtx: CollectorContext = {
    ...ctx,
    githubToken: effectiveToken,
  };

  const handlesUsed: AccountDiscoveryHandles = {
    npmUsername: (options.npmUsername ?? savedHandles.npmUsername ?? savedProfile?.login ?? '').trim(),
    vscodePublisher: (options.vscodePublisher ?? savedHandles.vscodePublisher ?? '').trim(),
    openvsxNamespace: (options.openvsxNamespace ?? savedHandles.openvsxNamespace ?? '').trim(),
  };

  const warnings: string[] = [];

  const [ghResult, npmResult, vscResult, ovsxResult, dshCatalog] = await Promise.all([
    fetchGitHubAccountRepos(effectiveCtx, {
      includePrivate: Boolean(options.includePrivateRepos),
      includeOrgs: options.includeOrgs !== false,
      includeArchived: Boolean(options.includeArchived),
    }),
    fetchNpmMaintainerPackages(handlesUsed.npmUsername, effectiveCtx),
    fetchVSCodePublisherExtensions(handlesUsed.vscodePublisher, effectiveCtx),
    fetchOpenVsxNamespaceExtensions(handlesUsed.openvsxNamespace, effectiveCtx),
    loadDshMarketCatalog(effectiveCtx).catch(() => null),
  ]);

  if (ghResult.warning) warnings.push(ghResult.warning);
  if (npmResult.warning) warnings.push(npmResult.warning);
  if (vscResult.warning) warnings.push(vscResult.warning);
  if (ovsxResult.warning) warnings.push(ovsxResult.warning);

  // Merge package.json signals from GitHub repos with maintainer-confirmed npm packages
  const confirmedNpmByName = new Map<string, ScannedNpmPackage>();
  for (const pkg of npmResult.packages) {
    confirmedNpmByName.set(pkg.name.toLowerCase(), pkg);
  }

  const unconfirmedNpmCandidates: Array<{ name: string; repoSlug: string }> = [];
  const unconfirmedVscodeCandidates: Array<{ id: string; repoSlug: string }> = [];

  for (const repo of ghResult.repos) {
    const sig = parsePackageJsonSignals(repo.packageJsonText);
    if (sig.npmName) {
      const existing = confirmedNpmByName.get(sig.npmName.toLowerCase());
      if (existing) {
        if (!existing.repoSlug) existing.repoSlug = repo.repoSlug;
      } else {
        unconfirmedNpmCandidates.push({ name: sig.npmName, repoSlug: repo.repoSlug });
      }
    }
    if (sig.vscodeExtensionId) {
      unconfirmedVscodeCandidates.push({ id: sig.vscodeExtensionId, repoSlug: repo.repoSlug });
    }
  }

  // Verify package.json npm candidates not already returned by maintainer search
  const npmAdapter = getAdapter('npm');
  const verifiedFromPkgJson = await runWithConcurrency(
    unconfirmedNpmCandidates.slice(0, 35),
    5,
    async (cand): Promise<ScannedNpmPackage | null> => {
      try {
        const meta = await npmAdapter.validateAndFetchMeta(cand.name, effectiveCtx);
        return {
          name: meta.identifier,
          version: meta.latestVersion,
          description: meta.description,
          repoSlug: cand.repoSlug,
          confirmedOnNpm: true,
        };
      } catch {
        return null;
      }
    }
  );

  for (const verified of verifiedFromPkgJson) {
    if (verified && !confirmedNpmByName.has(verified.name.toLowerCase())) {
      confirmedNpmByName.set(verified.name.toLowerCase(), verified);
    }
  }

  // Verify vscode / openvsx candidates discovered from package.json
  const extList: ScannedExtensionItem[] = [
    ...vscResult.extensions,
    ...ovsxResult.extensions,
  ];
  const seenExtKey = new Set(extList.map((e) => `${e.platform}:${e.id.toLowerCase()}`));

  const vscAdapter = getAdapter('vscode');
  const ovsxAdapter = getAdapter('openvsx');
  await runWithConcurrency(unconfirmedVscodeCandidates.slice(0, 15), 4, async (cand) => {
    const [vscMeta, ovsxMeta] = await Promise.allSettled([
      vscAdapter.validateAndFetchMeta(cand.id, effectiveCtx),
      ovsxAdapter.validateAndFetchMeta(cand.id, effectiveCtx),
    ]);
    if (vscMeta.status === 'fulfilled') {
      const k = `vscode:${vscMeta.value.identifier.toLowerCase()}`;
      if (!seenExtKey.has(k)) {
        seenExtKey.add(k);
        extList.push({
          platform: 'vscode',
          id: vscMeta.value.identifier,
          displayName: vscMeta.value.displayName,
          version: vscMeta.value.latestVersion,
          iconUrl: vscMeta.value.iconUrl,
          externalUrl: vscMeta.value.externalUrl,
          repoSlug: cand.repoSlug,
        });
      }
    }
    if (ovsxMeta.status === 'fulfilled') {
      const k = `openvsx:${ovsxMeta.value.identifier.toLowerCase()}`;
      if (!seenExtKey.has(k)) {
        seenExtKey.add(k);
        extList.push({
          platform: 'openvsx',
          id: ovsxMeta.value.identifier,
          displayName: ovsxMeta.value.displayName,
          version: ovsxMeta.value.latestVersion,
          iconUrl: ovsxMeta.value.iconUrl,
          externalUrl: ovsxMeta.value.externalUrl,
          repoSlug: cand.repoSlug,
        });
      }
    }
  });

  // Also link standalone publisher extensions to repos if slug/name matches
  const repoByLeaf = new Map(
    ghResult.repos.map((r) => [r.name.toLowerCase(), normalizeGitHubRepoSlug(r.repoSlug)])
  );
  for (const ext of extList) {
    if (!ext.repoSlug) {
      const leaf = ext.id.split('.')[1]?.toLowerCase();
      if (leaf && repoByLeaf.has(leaf)) {
        ext.repoSlug = repoByLeaf.get(leaf);
      }
    }
  }

  const [existingProjects, existingTargets] = await Promise.all([
    db
      .select({
        id: projects.id,
        slug: projects.slug,
        name: projects.name,
        repoUrl: projects.repoUrl,
      })
      .from(projects),
    db
      .select({
        projectId: targets.projectId,
        platform: targets.platform,
        identifier: targets.identifier,
      })
      .from(targets),
  ]);

  const prevKnownSet = new Set(
    (prevDigest?.knownTargetKeys ?? []).map((k) => k.toLowerCase())
  );

  const clustered = clusterDiscoveredAssets({
    repos: ghResult.repos,
    npmPackages: Array.from(confirmedNpmByName.values()),
    extensions: extList,
    dshCatalog,
    existingProjects,
    existingTargets,
    previousKnownKeys: prevKnownSet,
  });

  const allDiscoveredKeys = clustered.flatMap((p) =>
    p.targets.map((t) => `${t.platform}:${t.identifier.toLowerCase()}`)
  );
  const diff = computeNewAssetDiff(allDiscoveredKeys, prevDigest);

  const scannedAtMs = Date.now();
  await saveAccountScanDigest({
    scannedAtMs,
    totalProjects: clustered.length,
    totalTargets: allDiscoveredKeys.length,
    knownTargetKeys: Array.from(new Set(allDiscoveredKeys)).sort(),
    newlyDiscoveredCount: diff.newlyDiscoveredCount,
    newlyDiscoveredKeys: diff.newlyDiscoveredKeys,
  });

  return {
    scannedAtMs,
    accountLogin: ghResult.login ?? savedProfile?.login ?? null,
    handlesUsed,
    warnings,
    stats: {
      reposScanned: ghResult.repos.length,
      npmPackagesFound: confirmedNpmByName.size,
      extensionsFound: extList.length,
      recommendedCount: clustered.filter((p) => p.category === 'recommended').length,
      appendCount: clustered.filter((p) => p.category === 'append_targets').length,
      githubOnlyCount: clustered.filter((p) => p.category === 'github_only').length,
      alreadyMonitoredCount: clustered.filter((p) => p.category === 'already_monitored').length,
    },
    newlyDiscoveredCount: diff.newlyDiscoveredCount,
    projects: clustered,
  };
}
