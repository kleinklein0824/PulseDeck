import type { PlatformType } from '@/collectors/types';

export type ProjectObjectType =
  | 'dsh_plugin'
  | 'ide_extension'
  | 'npm_package'
  | 'github_repo';

export const OBJECT_TYPE_LABELS: Record<ProjectObjectType, string> = {
  dsh_plugin: 'DSH 插件',
  ide_extension: 'IDE 扩展',
  npm_package: 'npm 包',
  github_repo: 'GitHub 仓库',
};

export const OBJECT_TYPE_ORDER: ProjectObjectType[] = [
  'dsh_plugin',
  'ide_extension',
  'npm_package',
  'github_repo',
];

export function inferProjectObjectType(platforms: string[]): ProjectObjectType {
  const set = new Set(platforms.map((p) => p.toLowerCase()));
  if (set.has('dsh_market')) return 'dsh_plugin';
  if (set.has('vscode') || set.has('openvsx')) return 'ide_extension';
  if (set.has('npm') || set.has('npmmirror')) return 'npm_package';
  return 'github_repo';
}

export type ProjectRankSortKey =
  | 'score'
  | 'downloads'
  | 'stars'
  | 'recent7d'
  | 'growth'
  | 'channels'
  | 'name'
  | 'object_type';

export type ProjectSelectSortMode = 'downloads' | 'stars' | 'object_type' | 'name';

export type ProjectGrade = 'S' | 'A' | 'B' | 'C';

export interface RankedProjectItem {
  id: string;
  slug: string;
  name: string;
  description?: string | null;
  repoUrl?: string | null;
  homepageUrl?: string | null;
  iconUrl?: string | null;
  sortOrder: number;
  isPinned: boolean;
  totalCumulative: number;
  periodDownloads: number;
  last7dDownloads: number;
  prev7dDownloads: number;
  growth7dPct: number | null;
  stars: number;
  forks: number;
  marketRank: number | null;
  platforms: PlatformType[];
  primaryObjectType: ProjectObjectType;
  targetCount: number;
  latestVersion: string | null;
  sparkline7d: number[];
  compositeScore: number;
  grade: ProjectGrade;
}

export function computeCompositeInfluenceScore(input: {
  totalCumulative: number;
  last7dDownloads: number;
  stars: number;
  platformCount: number;
}): { score: number; grade: ProjectGrade } {
  const totalCumulative = Math.max(0, input.totalCumulative || 0);
  const last7dDownloads = Math.max(0, input.last7dDownloads || 0);
  const stars = Math.max(0, input.stars || 0);
  const platformCount = Math.max(0, input.platformCount || 0);

  if (totalCumulative === 0 && last7dDownloads === 0 && stars === 0) {
    const score = Math.min(15, platformCount * 5);
    return { score, grade: 'C' };
  }

  const dlScore = Math.min(
    100,
    (Math.log10(Math.max(1, totalCumulative) + 1) / 6) * 100
  );
  const velScore = Math.min(
    100,
    (Math.log10(Math.max(1, last7dDownloads) + 1) / 4.5) * 100
  );
  const starScore = Math.min(100, (Math.log10(Math.max(1, stars) + 1) / 4) * 100);
  const channelScore = Math.min(
    100,
    platformCount * 22 + (platformCount > 0 ? 12 : 0)
  );

  const score = Math.min(
    100,
    Math.max(
      0,
      Math.round(
        dlScore * 0.4 + velScore * 0.25 + starScore * 0.25 + channelScore * 0.1
      )
    )
  );

  const grade: ProjectGrade =
    score >= 80 ? 'S' : score >= 60 ? 'A' : score >= 35 ? 'B' : 'C';

  return { score, grade };
}

function compareNumbers(a: number, b: number, direction: 'desc' | 'asc'): number {
  return direction === 'desc' ? b - a : a - b;
}

export function sortRankedProjects<T extends RankedProjectItem>(
  items: T[],
  sortBy: ProjectRankSortKey,
  direction: 'desc' | 'asc' = 'desc',
  opts: { pinnedFirst?: boolean } = {}
): T[] {
  const list = [...items];
  const pinnedFirst = Boolean(opts.pinnedFirst);

  list.sort((a, b) => {
    if (pinnedFirst && a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }

    let primary = 0;
    switch (sortBy) {
      case 'score':
        primary = compareNumbers(a.compositeScore, b.compositeScore, direction);
        break;
      case 'downloads':
        primary = compareNumbers(a.totalCumulative, b.totalCumulative, direction);
        break;
      case 'stars':
        primary = compareNumbers(a.stars, b.stars, direction);
        break;
      case 'recent7d':
        primary = compareNumbers(a.last7dDownloads, b.last7dDownloads, direction);
        break;
      case 'growth': {
        if (a.growth7dPct === null && b.growth7dPct !== null) return 1;
        if (a.growth7dPct !== null && b.growth7dPct === null) return -1;
        if (a.growth7dPct !== null && b.growth7dPct !== null) {
          primary = compareNumbers(a.growth7dPct, b.growth7dPct, direction);
        }
        break;
      }
      case 'channels':
        primary = compareNumbers(a.platforms.length, b.platforms.length, direction);
        if (primary === 0) {
          primary = compareNumbers(a.targetCount, b.targetCount, direction);
        }
        break;
      case 'name': {
        const cmp = a.name.localeCompare(b.name, 'zh-CN');
        primary = direction === 'asc' ? cmp : -cmp;
        break;
      }
      case 'object_type': {
        const idxA = OBJECT_TYPE_ORDER.indexOf(a.primaryObjectType);
        const idxB = OBJECT_TYPE_ORDER.indexOf(b.primaryObjectType);
        primary = direction === 'asc' ? idxA - idxB : idxB - idxA;
        break;
      }
    }

    if (primary !== 0) return primary;
    if (b.totalCumulative !== a.totalCumulative) {
      return b.totalCumulative - a.totalCumulative;
    }
    if (b.stars !== a.stars) {
      return b.stars - a.stars;
    }
    return a.name.localeCompare(b.name, 'zh-CN');
  });

  return list;
}

export interface ProjectObjectGroup<T> {
  objectType: ProjectObjectType;
  label: string;
  items: T[];
}

export function groupProjectsByObjectType<
  T extends {
    primaryObjectType?: ProjectObjectType;
    totalCumulative?: number;
    stars?: number;
    name: string;
  },
>(
  items: T[],
  innerSort: 'downloads' | 'stars' | 'name' = 'downloads'
): ProjectObjectGroup<T>[] {
  const buckets = new Map<ProjectObjectType, T[]>();
  for (const ot of OBJECT_TYPE_ORDER) {
    buckets.set(ot, []);
  }

  for (const item of items) {
    const ot = item.primaryObjectType ?? 'github_repo';
    const arr = buckets.get(ot);
    if (arr) arr.push(item);
  }

  const groups: ProjectObjectGroup<T>[] = [];
  for (const ot of OBJECT_TYPE_ORDER) {
    const arr = buckets.get(ot) ?? [];
    if (arr.length === 0) continue;

    const sorted = [...arr].sort((a, b) => {
      if (innerSort === 'stars') {
        const diff = (b.stars ?? 0) - (a.stars ?? 0);
        if (diff !== 0) return diff;
      } else if (innerSort === 'name') {
        const cmp = a.name.localeCompare(b.name, 'zh-CN');
        if (cmp !== 0) return cmp;
      }
      const dlDiff = (b.totalCumulative ?? 0) - (a.totalCumulative ?? 0);
      if (dlDiff !== 0) return dlDiff;
      const starDiff = (b.stars ?? 0) - (a.stars ?? 0);
      if (starDiff !== 0) return starDiff;
      return a.name.localeCompare(b.name, 'zh-CN');
    });

    groups.push({
      objectType: ot,
      label: OBJECT_TYPE_LABELS[ot],
      items: sorted,
    });
  }

  return groups;
}
