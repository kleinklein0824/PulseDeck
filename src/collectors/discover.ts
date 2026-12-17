import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import { loadDshMarketCatalog } from './catalog-cache';
import { fetchJsonWithRetry } from './http';
import { getAdapter } from './registry';
import { parseMultiSourceInput } from './url-parser';
import { encodeNpmRegistryName } from './adapters/npm';
import type { CollectorContext, DshCatalogEntry, PlatformType } from './types';

export interface DiscoveredTargetSuggestion {
  platform: PlatformType;
  identifier: string;
  displayName: string;
  countsTowardTotal: boolean;
  latestVersion?: string;
  externalUrl?: string;
  iconUrl?: string;
  previewNote?: string;
  alreadyMonitored?: boolean;
}

export interface DiscoveryResult {
  query: string;
  suggestedProject: {
    name: string;
    slug: string;
    description?: string;
    repoUrl?: string;
    homepageUrl?: string;
    iconUrl?: string;
  };
  suggestedTargets: DiscoveredTargetSuggestion[];
  dshCatalogMatch?: {
    name: string;
    marketRank: number | null;
    category: string | null;
    downloads30d: number | null;
  };
  existingProject?: {
    id: string;
    slug: string;
    name: string;
    existingTargetKeys: string[];
  };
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

function parseRepoFromUrl(url?: string | null): string | null {
  if (!url) return null;
  const m = url.match(/github\.com[:/]([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git|[/?#]|$)/i);
  if (!m) return null;
  return m[1].replace(/\.git$/i, '');
}

async function probeGitHubPackageJson(
  repoSlug: string,
  ctx: CollectorContext
): Promise<{ name?: string; description?: string; homepage?: string } | null> {
  const candidates = [
    `https://cdn.jsdelivr.net/gh/${repoSlug}@HEAD/package.json`,
    `https://raw.githubusercontent.com/${repoSlug}/HEAD/package.json`,
  ];
  for (const url of candidates) {
    try {
      const pkg = await fetchJsonWithRetry<{
        name?: string;
        private?: boolean;
        description?: string;
        homepage?: string;
      }>(url, {
        signal: ctx.signal,
        timeoutMs: 5_000,
        maxRetries: 0,
      });
      if (pkg.private === true || !pkg.name) return null;
      return pkg;
    } catch {
      // Try next CDN/raw origin
    }
  }
  return null;
}

async function probeNpmRepository(
  pkgName: string,
  ctx: CollectorContext
): Promise<{ repoSlug?: string; homepage?: string; description?: string } | null> {
  const encoded = encodeNpmRegistryName(pkgName);
  const registries = [
    `https://registry.npmjs.org/${encoded}`,
    `https://registry.npmmirror.com/${encoded}`,
  ];
  for (const url of registries) {
    try {
      const data = await fetchJsonWithRetry<{
        description?: string;
        homepage?: string;
        repository?: string | { url?: string };
        bugs?: { url?: string };
      }>(url, {
        signal: ctx.signal,
        timeoutMs: 8_000,
        maxRetries: 0,
      });
      const rawRepo =
        typeof data.repository === 'string' ? data.repository : data.repository?.url;
      const repoSlug =
        parseRepoFromUrl(rawRepo) ??
        parseRepoFromUrl(data.bugs?.url) ??
        parseRepoFromUrl(data.homepage);
      return {
        repoSlug: repoSlug ?? undefined,
        homepage: data.homepage,
        description: data.description,
      };
    } catch {
      // Fallback to mirror registry
    }
  }
  return null;
}

/**
 * Cross-checks dsh-market catalog, GitHub (including package.json), npm (including repository.url),
 * npmmirror, VS Code Marketplace, and Open VSX from one or more pasted URLs/identifiers.
 */
export async function discoverProjectAssets(
  rawQuery: string,
  ctx: CollectorContext = {}
): Promise<DiscoveryResult> {
  const query = rawQuery.trim();
  if (!query) {
    throw new Error('Discovery query cannot be empty.');
  }

  const parsed = parseMultiSourceInput(query);
  const githubRepos = [...parsed.githubRepos];
  const npmPackages = [...parsed.npmPackages];
  const vscodeIds = [...parsed.vscodeIds];
  const openvsxIds = [...parsed.openvsxIds];

  // Cross-pair VS Code & Open VSX IDs so pasting either marketplace URL discovers both
  for (const id of vscodeIds) {
    if (!openvsxIds.some((x) => x.toLowerCase() === id.toLowerCase())) {
      openvsxIds.push(id);
    }
  }
  for (const id of openvsxIds) {
    if (!vscodeIds.some((x) => x.toLowerCase() === id.toLowerCase())) {
      vscodeIds.push(id);
    }
  }

  // 1. Check awesome-dsh-plugin catalog for instant repo <-> npm <-> dsh-market cross-reference
  let catalogMatch: DshCatalogEntry | undefined;
  try {
    const catalog = await loadDshMarketCatalog(ctx);
    const lookupKeys = [
      ...parsed.dshKeys,
      ...githubRepos,
      ...npmPackages,
      query,
    ];
    for (const rawKey of lookupKeys) {
      const k = rawKey.toLowerCase();
      const hit = catalog.byRepo.get(k) ?? catalog.byNpm.get(k) ?? catalog.byName.get(k);
      if (hit) {
        catalogMatch = hit;
        break;
      }
    }
    if (catalogMatch) {
      if (
        catalogMatch.repoKey.includes('/') &&
        !githubRepos.some((r) => r.toLowerCase() === catalogMatch!.repoKey)
      ) {
        githubRepos.push(catalogMatch.repoKey);
      }
      if (
        catalogMatch.npm &&
        !npmPackages.some((p) => p.toLowerCase() === catalogMatch!.npm!.toLowerCase())
      ) {
        npmPackages.push(catalogMatch.npm);
      }
    }
  } catch {
    // Catalog lookup is optional
  }

  // 2. Bidirectional GitHub package.json <-> npm repository.url enrichment
  if (githubRepos.length > 0 && npmPackages.length === 0) {
    const pkgJson = await probeGitHubPackageJson(githubRepos[0], ctx);
    if (pkgJson?.name) {
      npmPackages.push(pkgJson.name);
    } else {
      const repoLeaf = githubRepos[0].split('/')[1];
      if (repoLeaf) npmPackages.push(repoLeaf);
    }
  } else if (npmPackages.length > 0 && githubRepos.length === 0) {
    const npmRepo = await probeNpmRepository(npmPackages[0], ctx);
    if (npmRepo?.repoSlug) {
      githubRepos.push(npmRepo.repoSlug);
    }
  }

  // Re-check dsh-market catalog if enrichment uncovered a new repo or npm package
  if (!catalogMatch && (githubRepos.length > 0 || npmPackages.length > 0)) {
    try {
      const catalog = await loadDshMarketCatalog(ctx);
      for (const k of [...githubRepos, ...npmPackages]) {
        const hit = catalog.byRepo.get(k.toLowerCase()) ?? catalog.byNpm.get(k.toLowerCase());
        if (hit) {
          catalogMatch = hit;
          break;
        }
      }
    } catch {
      // ignore
    }
  }

  const suggestions: DiscoveredTargetSuggestion[] = [];
  const seenTarget = new Set<string>();
  const pushSuggestion = (item: DiscoveredTargetSuggestion) => {
    const key = `${item.platform}:${item.identifier.toLowerCase()}`;
    if (seenTarget.has(key)) return;
    seenTarget.add(key);
    suggestions.push(item);
  };

  let projectName =
    catalogMatch?.name ?? npmPackages[0] ?? githubRepos[0]?.split('/')[1] ?? query;
  let projectDesc = catalogMatch?.description ?? undefined;
  let projectIcon: string | undefined;
  let repoUrl = githubRepos[0] ? `https://github.com/${githubRepos[0]}` : undefined;
  const homepageUrl = catalogMatch?.page ?? undefined;

  const checks: Array<Promise<void>> = [];

  for (const pkg of npmPackages.slice(0, 4)) {
    checks.push(
      getAdapter('npm')
        .validateAndFetchMeta(pkg, ctx)
        .then((meta) => {
          pushSuggestion({
            platform: 'npm',
            identifier: meta.identifier,
            displayName: meta.displayName,
            countsTowardTotal: true,
            latestVersion: meta.latestVersion,
            externalUrl: meta.externalUrl,
            previewNote: '官方 npm 日下载量 + 历史回溯 + 发版时间',
          });
          if (!projectDesc && meta.description) projectDesc = meta.description;
        })
        .catch(() => {})
    );

    checks.push(
      getAdapter('npmmirror')
        .validateAndFetchMeta(pkg, ctx)
        .then((meta) => {
          pushSuggestion({
            platform: 'npmmirror',
            identifier: meta.identifier,
            displayName: meta.displayName,
            countsTowardTotal: true,
            latestVersion: meta.latestVersion,
            externalUrl: meta.externalUrl,
            previewNote: '中国区 npmmirror 镜像下载 + 分版本统计',
          });
        })
        .catch(() => {})
    );
  }

  for (const slug of githubRepos.slice(0, 3)) {
    checks.push(
      getAdapter('github_release')
        .validateAndFetchMeta(slug, ctx)
        .then((meta) => {
          pushSuggestion({
            platform: 'github_release',
            identifier: meta.identifier,
            displayName: meta.displayName,
            countsTowardTotal: true,
            latestVersion: meta.latestVersion,
            externalUrl: meta.externalUrl,
            iconUrl: meta.iconUrl,
            previewNote: 'GitHub Releases 附件下载 + Stars / Forks',
          });
          if (!repoUrl) repoUrl = `https://github.com/${meta.identifier}`;
          if (!projectIcon && meta.iconUrl) projectIcon = meta.iconUrl;
          if (!projectDesc && meta.description) projectDesc = meta.description;
        })
        .catch(() => {})
    );
  }

  if (catalogMatch) {
    pushSuggestion({
      platform: 'dsh_market',
      identifier: catalogMatch.repoKey || catalogMatch.name,
      displayName: `dsh-market · ${catalogMatch.name}`,
      countsTowardTotal: false,
      latestVersion: catalogMatch.version ?? undefined,
      externalUrl: catalogMatch.page ?? 'https://awesome-dsh-plugin.com',
      previewNote: `DSH 市场排名 #${catalogMatch.marketRank ?? '—'}（仅元数据对账，不重复计入总下载）`,
    });
  }

  for (const vscId of vscodeIds.slice(0, 2)) {
    checks.push(
      getAdapter('vscode')
        .validateAndFetchMeta(vscId, ctx)
        .then((meta) => {
          pushSuggestion({
            platform: 'vscode',
            identifier: meta.identifier,
            displayName: meta.displayName,
            countsTowardTotal: true,
            latestVersion: meta.latestVersion,
            externalUrl: meta.externalUrl,
            iconUrl: meta.iconUrl,
            previewNote: 'VS Code Marketplace（独立拆分纯安装 Installs 与 Updates）',
          });
          if (!projectIcon && meta.iconUrl) projectIcon = meta.iconUrl;
          projectName = meta.displayName.replace(/^VS Code · /, '');
        })
        .catch(() => {})
    );
  }

  for (const ovsxId of openvsxIds.slice(0, 2)) {
    checks.push(
      getAdapter('openvsx')
        .validateAndFetchMeta(ovsxId, ctx)
        .then((meta) => {
          pushSuggestion({
            platform: 'openvsx',
            identifier: meta.identifier,
            displayName: meta.displayName,
            countsTowardTotal: true,
            latestVersion: meta.latestVersion,
            externalUrl: meta.externalUrl,
            iconUrl: meta.iconUrl,
            previewNote: 'Open VSX Registry 累计下载与评分快照',
          });
        })
        .catch(() => {})
    );
  }

  await Promise.all(checks);

  const order: PlatformType[] = [
    'npm',
    'npmmirror',
    'github_release',
    'dsh_market',
    'vscode',
    'openvsx',
  ];
  suggestions.sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform));

  const slugBase = parseRepoFromUrl(repoUrl)?.split('/')[1] ?? projectName;
  const suggestedSlug = toSlug(slugBase);

  // Detect if an existing project in DB already matches slug, repoUrl, or any discovered target
  await ensureSchema();
  const allProjects = await db.select().from(projects);
  const allTargets = await db.select().from(targets);

  const suggestionKeys = new Set(
    suggestions.map((s) => `${s.platform}:${s.identifier.toLowerCase()}`)
  );

  let matchedProject = allProjects.find(
    (p) =>
      p.slug.toLowerCase() === suggestedSlug ||
      (repoUrl && p.repoUrl?.toLowerCase() === repoUrl.toLowerCase())
  );
  if (!matchedProject) {
    const matchedTarget = allTargets.find((t) =>
      suggestionKeys.has(`${t.platform}:${t.identifier.toLowerCase()}`)
    );
    if (matchedTarget) {
      matchedProject = allProjects.find((p) => p.id === matchedTarget.projectId);
    }
  }

  let existingProject: DiscoveryResult['existingProject'];
  if (matchedProject) {
    const existingKeys = allTargets
      .filter((t) => t.projectId === matchedProject!.id)
      .map((t) => `${t.platform}:${t.identifier.toLowerCase()}`);
    const existingKeySet = new Set(existingKeys);
    for (const s of suggestions) {
      if (existingKeySet.has(`${s.platform}:${s.identifier.toLowerCase()}`)) {
        s.alreadyMonitored = true;
      }
    }
    existingProject = {
      id: matchedProject.id,
      slug: matchedProject.slug,
      name: matchedProject.name,
      existingTargetKeys: existingKeys,
    };
  }

  return {
    query,
    suggestedProject: {
      name: projectName,
      slug: suggestedSlug,
      description: projectDesc,
      repoUrl,
      homepageUrl,
      iconUrl: projectIcon,
    },
    suggestedTargets: suggestions,
    dshCatalogMatch: catalogMatch
      ? {
          name: catalogMatch.name,
          marketRank: catalogMatch.marketRank,
          category: catalogMatch.category,
          downloads30d: catalogMatch.downloads,
        }
      : undefined,
    existingProject,
  };
}
