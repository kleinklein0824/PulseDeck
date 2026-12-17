import { describe, expect, it } from 'vitest';
import {
  computeCompositeInfluenceScore,
  groupProjectsByObjectType,
  inferProjectObjectType,
  sortRankedProjects,
  type RankedProjectItem,
} from '@/lib/project-ranking';

function makeProject(partial: Partial<RankedProjectItem> & { id: string; name: string }): RankedProjectItem {
  return {
    slug: partial.id,
    description: null,
    repoUrl: null,
    homepageUrl: null,
    iconUrl: null,
    sortOrder: 0,
    isPinned: false,
    totalCumulative: 0,
    periodDownloads: 0,
    last7dDownloads: 0,
    prev7dDownloads: 0,
    growth7dPct: null,
    stars: 0,
    forks: 0,
    marketRank: null,
    platforms: ['github_release'],
    primaryObjectType: 'github_repo',
    targetCount: 1,
    latestVersion: null,
    sparkline7d: [0, 0, 0, 0, 0, 0, 0],
    compositeScore: 0,
    grade: 'C',
    ...partial,
  };
}

describe('project-ranking engine', () => {
  it('infers primary object type from platform list', () => {
    expect(inferProjectObjectType(['npm', 'npmmirror', 'dsh_market'])).toBe('dsh_plugin');
    expect(inferProjectObjectType(['vscode', 'openvsx', 'github_release'])).toBe('ide_extension');
    expect(inferProjectObjectType(['npm', 'github_release'])).toBe('npm_package');
    expect(inferProjectObjectType(['github_release'])).toBe('github_repo');
  });

  it('computes monotonic composite influence score and S/A/B/C grades', () => {
    const empty = computeCompositeInfluenceScore({
      totalCumulative: 0,
      last7dDownloads: 0,
      stars: 0,
      platformCount: 2,
    });
    expect(empty.score).toBeLessThanOrEqual(15);
    expect(empty.grade).toBe('C');

    const mid = computeCompositeInfluenceScore({
      totalCumulative: 25_000,
      last7dDownloads: 1_200,
      stars: 180,
      platformCount: 2,
    });
    const top = computeCompositeInfluenceScore({
      totalCumulative: 1_500_000,
      last7dDownloads: 40_000,
      stars: 8_000,
      platformCount: 4,
    });
    expect(top.score).toBeGreaterThan(mid.score);
    expect(top.grade).toBe('S');
  });

  it('sorts projects across downloads, stars, recent7d, growth (nulls last), channels, name, and object_type', () => {
    const items: RankedProjectItem[] = [
      makeProject({
        id: 'p-dsh',
        name: 'Alpha Plugin',
        primaryObjectType: 'dsh_plugin',
        platforms: ['npm', 'dsh_market'],
        totalCumulative: 50_000,
        last7dDownloads: 500,
        stars: 900,
        growth7dPct: 12.5,
        compositeScore: 72,
      }),
      makeProject({
        id: 'p-npm',
        name: 'Beta CLI',
        primaryObjectType: 'npm_package',
        platforms: ['npm', 'npmmirror', 'github_release'],
        totalCumulative: 120_000,
        last7dDownloads: 3_000,
        stars: 200,
        growth7dPct: null,
        compositeScore: 78,
      }),
      makeProject({
        id: 'p-ide',
        name: 'Gamma Ext',
        primaryObjectType: 'ide_extension',
        platforms: ['vscode'],
        totalCumulative: 10_000,
        last7dDownloads: 1_500,
        stars: 1_500,
        growth7dPct: 45,
        compositeScore: 74,
      }),
    ];

    expect(sortRankedProjects(items, 'downloads', 'desc').map((i) => i.id)).toEqual([
      'p-npm',
      'p-dsh',
      'p-ide',
    ]);
    expect(sortRankedProjects(items, 'downloads', 'asc').map((i) => i.id)).toEqual([
      'p-ide',
      'p-dsh',
      'p-npm',
    ]);
    expect(sortRankedProjects(items, 'stars', 'desc').map((i) => i.id)).toEqual([
      'p-ide',
      'p-dsh',
      'p-npm',
    ]);
    expect(sortRankedProjects(items, 'recent7d', 'desc').map((i) => i.id)).toEqual([
      'p-npm',
      'p-ide',
      'p-dsh',
    ]);
    expect(sortRankedProjects(items, 'growth', 'desc').map((i) => i.id)).toEqual([
      'p-ide',
      'p-dsh',
      'p-npm',
    ]);
    expect(sortRankedProjects(items, 'growth', 'asc').map((i) => i.id)).toEqual([
      'p-dsh',
      'p-ide',
      'p-npm',
    ]);
    expect(sortRankedProjects(items, 'channels', 'desc').map((i) => i.id)).toEqual([
      'p-npm',
      'p-dsh',
      'p-ide',
    ]);
    expect(sortRankedProjects(items, 'name', 'asc').map((i) => i.id)).toEqual([
      'p-dsh',
      'p-npm',
      'p-ide',
    ]);
    expect(sortRankedProjects(items, 'object_type', 'asc').map((i) => i.id)).toEqual([
      'p-dsh',
      'p-ide',
      'p-npm',
    ]);
  });

  it('groups projects by object type in canonical order and omits empty groups', () => {
    const groups = groupProjectsByObjectType(
      [
        makeProject({
          id: 'npm-1',
          name: 'Z-Lib',
          primaryObjectType: 'npm_package',
          totalCumulative: 500,
        }),
        makeProject({
          id: 'npm-2',
          name: 'A-Lib',
          primaryObjectType: 'npm_package',
          totalCumulative: 2_500,
        }),
        makeProject({
          id: 'dsh-1',
          name: 'DSH-One',
          primaryObjectType: 'dsh_plugin',
          totalCumulative: 800,
        }),
      ],
      'downloads'
    );

    expect(groups.map((g) => g.objectType)).toEqual(['dsh_plugin', 'npm_package']);
    expect(groups[1].items.map((i) => i.id)).toEqual(['npm-2', 'npm-1']);
  });
});
