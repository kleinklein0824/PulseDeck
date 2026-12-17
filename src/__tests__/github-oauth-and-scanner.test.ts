import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildGitHubOAuthScopes,
  pollGitHubDeviceToken,
  startGitHubDeviceFlow,
} from '@/lib/github-oauth';
import {
  clusterDiscoveredAssets,
  computeNewAssetDiff,
  extractGitHubRepoSlugFromUrl,
  parsePackageJsonSignals,
} from '@/collectors/account-scanner';
import type { DshCatalogIndex } from '@/collectors/types';

describe('GitHub OAuth Device Flow', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds minimal read:user scopes by default and appends optional scopes', () => {
    expect(buildGitHubOAuthScopes({})).toEqual(['read:user']);
    expect(buildGitHubOAuthScopes({ includePrivateRepos: true })).toEqual([
      'read:user',
      'repo',
    ]);
    expect(buildGitHubOAuthScopes({ includePrivateRepos: true, includeGist: true })).toEqual([
      'read:user',
      'repo',
      'gist',
    ]);
  });

  it('starts device flow and surfaces friendly error when Device Flow is disabled on OAuth App', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            device_code: 'dev_123',
            user_code: 'ABCD-1234',
            verification_uri: 'https://github.com/login/device',
            expires_in: 900,
            interval: 5,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: 'unauthorized_client',
            error_description: 'Device Flow is not enabled for this OAuth application.',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const started = await startGitHubDeviceFlow({
      clientId: 'Ov23liTestClient',
      includeGist: true,
    });
    expect(started.userCode).toBe('ABCD-1234');
    expect(started.scopes).toEqual(['read:user', 'gist']);

    await expect(
      startGitHubDeviceFlow({ clientId: 'Ov23liTestClient' })
    ).rejects.toThrow(/Enable Device Flow/);
  });

  it('handles pending, slow_down, expired, and denied poll states', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'slow_down', interval: 15 }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'expired_token' }), { status: 200 })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'access_denied' }), { status: 200 })
      );
    vi.stubGlobal('fetch', fetchMock);

    expect(
      await pollGitHubDeviceToken({ clientId: 'Ov23liTest', deviceCode: 'dev_1' })
    ).toEqual({ status: 'pending' });
    expect(
      await pollGitHubDeviceToken({ clientId: 'Ov23liTest', deviceCode: 'dev_1' })
    ).toEqual({ status: 'slow_down', interval: 15 });

    const expired = await pollGitHubDeviceToken({
      clientId: 'Ov23liTest',
      deviceCode: 'dev_1',
    });
    expect(expired.status).toBe('expired');

    const denied = await pollGitHubDeviceToken({
      clientId: 'Ov23liTest',
      deviceCode: 'dev_1',
    });
    expect(denied.status).toBe('denied');
  });
});

describe('Account Scanner Pure Logic', () => {
  it('parses package.json signals accurately for npm, private monorepo roots, and VS Code extensions', () => {
    const npmPkg = parsePackageJsonSignals(
      JSON.stringify({ name: '@scope/cli', description: 'CLI tool' })
    );
    expect(npmPkg.npmName).toBe('@scope/cli');
    expect(npmPkg.isPrivate).toBe(false);
    expect(npmPkg.vscodeExtensionId).toBeUndefined();

    const monoRoot = parsePackageJsonSignals(
      JSON.stringify({ name: 'monorepo-root', private: true })
    );
    expect(monoRoot.isPrivate).toBe(true);
    expect(monoRoot.npmName).toBeUndefined();

    const vscExt = parsePackageJsonSignals(
      JSON.stringify({
        name: 'pulsedeck-ext',
        publisher: 'klein',
        engines: { vscode: '^1.90.0' },
      })
    );
    expect(vscExt.vscodeExtensionId).toBe('klein.pulsedeck-ext');
    expect(vscExt.npmName).toBeUndefined();

    expect(parsePackageJsonSignals('{bad json')).toEqual({ isPrivate: false });
  });

  it('extracts normalized GitHub slugs from repository URLs', () => {
    expect(extractGitHubRepoSlugFromUrl('git+https://github.com/klein/pulsedeck.git')).toBe(
      'klein/pulsedeck'
    );
    expect(extractGitHubRepoSlugFromUrl('github:klein/pulsedeck')).toBe('klein/pulsedeck');
    expect(extractGitHubRepoSlugFromUrl('https://gitlab.com/klein/other')).toBeNull();
  });

  it('clusters monorepo npm packages + GitHub repo + dsh-market and enforces anti-double-counting', () => {
    const dshCatalog: DshCatalogIndex = {
      byRepo: new Map([
        [
          'klein/pulsedeck',
          {
            name: 'PulseDeck',
            owner: 'klein',
            repoKey: 'klein/pulsedeck',
            npm: '@klein/pulsedeck',
            version: '0.4.0',
            stars: 120,
            downloads: 3400,
            downloadsNpm: 2200,
            downloadsNpmmirror: 1200,
            githubReleaseDownloads: 0,
            marketRank: 12,
            categoryRank: 3,
            category: 'devtools',
            description: 'Plugin monitor',
            page: 'https://awesome-dsh-plugin.com/p/klein/pulsedeck',
          },
        ],
      ]),
      byNpm: new Map(),
      byName: new Map(),
      totalEntries: 1,
      fetchedAt: Date.now(),
    };

    const clustered = clusterDiscoveredAssets({
      repos: [
        {
          repoSlug: 'klein/pulsedeck',
          name: 'pulsedeck',
          stars: 120,
          forks: 10,
          url: 'https://github.com/klein/pulsedeck',
          isPrivate: false,
          isArchived: false,
          releaseCount: 2,
          latestReleaseTag: 'v0.4.0',
        },
        {
          repoSlug: 'klein/toy-notes',
          name: 'toy-notes',
          stars: 1,
          forks: 0,
          url: 'https://github.com/klein/toy-notes',
          isPrivate: false,
          isArchived: false,
          releaseCount: 0,
        },
      ],
      npmPackages: [
        {
          name: '@klein/pulsedeck',
          version: '0.4.0',
          repoSlug: 'klein/pulsedeck',
          confirmedOnNpm: true,
        },
        {
          name: '@klein/pulsedeck-cli',
          version: '0.4.0',
          repoSlug: 'klein/pulsedeck',
          confirmedOnNpm: true,
        },
      ],
      extensions: [],
      dshCatalog,
      existingProjects: [
        {
          id: 'proj_1',
          slug: 'pulsedeck',
          name: 'PulseDeck',
          repoUrl: 'https://github.com/klein/pulsedeck',
        },
      ],
      existingTargets: [
        {
          projectId: 'proj_1',
          platform: 'npm',
          identifier: '@klein/pulsedeck',
        },
      ],
      previousKnownKeys: new Set(['npm:@klein/pulsedeck']),
    });

    const mainProj = clustered.find((p) => p.repoSlug === 'klein/pulsedeck');
    expect(mainProj).toBeDefined();
    expect(mainProj?.category).toBe('append_targets');
    expect(mainProj?.existingProject?.id).toBe('proj_1');

    const npmTarget = mainProj?.targets.find(
      (t) => t.platform === 'npm' && t.identifier === '@klein/pulsedeck'
    );
    expect(npmTarget?.alreadyMonitored).toBe(true);
    expect(npmTarget?.isNewSinceLastScan).toBe(false);

    const cliTarget = mainProj?.targets.find(
      (t) => t.platform === 'npm' && t.identifier === '@klein/pulsedeck-cli'
    );
    expect(cliTarget?.alreadyMonitored).toBe(false);
    expect(cliTarget?.isNewSinceLastScan).toBe(true);

    const dshTarget = mainProj?.targets.find((t) => t.platform === 'dsh_market');
    expect(dshTarget?.countsTowardTotal).toBe(false);

    const toyProj = clustered.find((p) => p.repoSlug === 'klein/toy-notes');
    expect(toyProj?.category).toBe('github_only');
  });

  it('computes newly discovered asset diff accurately', () => {
    const diff = computeNewAssetDiff(
      ['npm:pkg-a', 'npm:pkg-b', 'github_release:user/repo'],
      {
        scannedAtMs: 1000,
        totalProjects: 1,
        totalTargets: 1,
        knownTargetKeys: ['npm:pkg-a'],
        newlyDiscoveredCount: 0,
        newlyDiscoveredKeys: [],
      }
    );
    expect(diff.newlyDiscoveredCount).toBe(2);
    expect(diff.newlyDiscoveredKeys).toEqual(['github_release:user/repo', 'npm:pkg-b']);
  });
});
