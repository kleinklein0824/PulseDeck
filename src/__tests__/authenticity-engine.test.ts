import { afterEach, describe, expect, it, vi } from 'vitest';
import { addUtcDays } from '@/collectors/delta-engine';
import * as githubTraffic from '@/collectors/github-traffic';
import * as dbModule from '@/db';
import { computeAuthenticityReport } from '@/lib/authenticity-engine';
import * as githubOAuth from '@/lib/github-oauth';
import * as settingsModule from '@/lib/settings';

describe('authenticity de-noising engine', () => {
  it('strips passive npm bot floor and isolated release spikes for low-Star packages', () => {
    const start = '2026-11-18';
    const dailyRows = Array.from({ length: 30 }, (_, i) => {
      const date = addUtcDays(start, i);
      const isReleaseDay = i === 24; // mirrors v1.1.9 spike
      return {
        date,
        npm: isReleaseDay ? 250 : 48 + (i % 5),
        npmmirror: isReleaseDay ? 14 : 8 + (i % 4),
        github_release: isReleaseDay ? 4 : i % 3 === 0 ? 2 : 0,
        vscode: 0,
        openvsx: 0,
      };
    });

    const report = computeAuthenticityReport({
      projectName: 'dsh-official-skin',
      preset: 'balanced',
      dailyRows,
      releases: [{ version: '1.1.9', publishedDate: addUtcDays(start, 24) }],
      annotations: [],
      totalStars: 1,
      hasGitHubRepo: true,
      authorConfig: {
        perReleaseNpm: 0,
        perReleaseMirror: 2,
        perReleaseGithub: 1,
        manualLogs: [],
      },
    });

    expect(report.summary.rawTotal).toBeGreaterThan(1900);
    expect(report.summary.totalNpmBotFloor).toBeGreaterThan(1000);
    expect(report.summary.totalReleaseBotSpike).toBeGreaterThan(150);
    expect(report.summary.totalAuthorDeducted).toBe(3); // 2 mirror + 1 github
    expect(report.summary.noisePct).toBeGreaterThan(55);
    expect(report.summary.estimatedReal).toBeLessThan(report.summary.rawTotal * 0.45);
    expect(report.summary.highSignalNet).toBe(report.summary.highSignalRaw - 3);
  });

  it('protects popular high-Star packages via baseBotCeiling cap', () => {
    const start = '2026-11-01';
    const dailyRows = Array.from({ length: 20 }, (_, i) => ({
      date: addUtcDays(start, i),
      npm: 10_000 + i * 20,
      npmmirror: 1_500 + i * 4,
      github_release: 200,
      vscode: 0,
      openvsx: 0,
    }));

    const report = computeAuthenticityReport({
      projectName: 'popular-pkg',
      preset: 'balanced',
      dailyRows,
      releases: [],
      annotations: [],
      totalStars: 5_000,
      hasGitHubRepo: true,
      authorConfig: {
        perReleaseNpm: 0,
        perReleaseMirror: 0,
        perReleaseGithub: 0,
        manualLogs: [],
      },
      trafficSummary: {
        totalViewsUniques: 8_500,
        totalClonesUniques: 1_200,
        archivedDays: 20,
      },
    });

    // balanced ceiling = 65 * (1 - 0.15) = 55.25 -> 55/day max
    expect(report.summary.totalNpmBotFloor).toBeLessThanOrEqual(20 * 56);
    expect(report.summary.estimatedReal / report.summary.rawTotal).toBeGreaterThan(0.98);
    expect(report.grade).toBe('A');
  });

  it('preserves cross-channel resonance surges without stripping npm growth', () => {
    const start = '2026-11-01';
    const dailyRows = Array.from({ length: 25 }, (_, i) => {
      const isSurge = i === 18;
      return {
        date: addUtcDays(start, i),
        npm: isSurge ? 220 : 50,
        npmmirror: isSurge ? 60 : 12,
        github_release: isSurge ? 20 : 2,
        vscode: 0,
        openvsx: 0,
      };
    });

    const report = computeAuthenticityReport({
      projectName: 'resonant-pkg',
      preset: 'balanced',
      dailyRows,
      releases: [{ version: '2.0.0', publishedDate: addUtcDays(start, 18) }],
      annotations: [],
      totalStars: 120,
      hasGitHubRepo: true,
      authorConfig: {
        perReleaseNpm: 0,
        perReleaseMirror: 0,
        perReleaseGithub: 0,
        manualLogs: [],
      },
    });

    expect(report.summary.totalReleaseBotSpike).toBe(0);
  });

  it('deduplicates multi-platform releases on the same day and clamps manual deductions >= 0', () => {
    const start = '2026-12-01';
    const dailyRows = Array.from({ length: 10 }, (_, i) => ({
      date: addUtcDays(start, i),
      npm: 20,
      npmmirror: i === 5 ? 4 : 2,
      github_release: i === 5 ? 1 : 0,
      vscode: 0,
      openvsx: 0,
    }));

    const report = computeAuthenticityReport({
      projectName: 'dedup-test',
      preset: 'balanced',
      dailyRows,
      // Same version published to npm & GitHub on day 5 -> counts once
      releases: [
        { version: 'v1.0.0', publishedDate: addUtcDays(start, 5), platform: 'npm' },
        { version: '1.0.0', publishedDate: addUtcDays(start, 5), platform: 'github_release' },
      ],
      annotations: [],
      totalStars: 10,
      hasGitHubRepo: true,
      authorConfig: {
        perReleaseNpm: 0,
        perReleaseMirror: 2,
        perReleaseGithub: 1,
        manualLogs: [
          {
            id: 'm1',
            projectId: '',
            date: addUtcDays(start, 5),
            platform: 'npmmirror',
            count: 99, // exceeds remaining 2 -> clamped
            note: 'heavy local test',
          },
        ],
      },
    });

    // Day 5 had 4 mirror + 1 github_release = 5 highSignal; max deductible = 5
    expect(report.summary.releaseEventsCount).toBe(1);
    const day5 = report.dailySeries[5];
    expect(day5.highSignalNet).toBe(0);
    expect(day5.estimatedReal).toBeGreaterThanOrEqual(0);
    expect(day5.authorDeducted).toBe(5);
  });

  it('maintains preset monotonicity and embeds GitHub Traffic uniques in honest statements', () => {
    const start = '2026-12-01';
    const dailyRows = Array.from({ length: 14 }, (_, i) => ({
      date: addUtcDays(start, i),
      npm: 55,
      npmmirror: 12,
      github_release: 3,
      vscode: 0,
      openvsx: 0,
    }));

    const report = computeAuthenticityReport({
      projectName: 'PulseDeck',
      preset: 'balanced',
      dailyRows,
      releases: [],
      annotations: [],
      totalStars: 15,
      hasGitHubRepo: true,
      authorConfig: {
        perReleaseNpm: 0,
        perReleaseMirror: 0,
        perReleaseGithub: 0,
        manualLogs: [],
      },
      trafficSummary: {
        totalViewsUniques: 142,
        totalClonesUniques: 37,
        archivedDays: 14,
      },
    });

    expect(report.summary.conservativeReal).toBeLessThanOrEqual(
      report.summary.balancedReal
    );
    expect(report.summary.balancedReal).toBeLessThanOrEqual(report.summary.relaxedReal);

    const resumeStmt = report.statements.find((s) => s.id === 'resume');
    expect(resumeStmt?.content).toContain('142');
    expect(resumeStmt?.content).toContain('37');
  });
});

describe('OAuth public_repo scope & GitHub Traffic collector', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('builds minimal public_repo scope without forcing repo private access', () => {
    expect(githubOAuth.buildGitHubOAuthScopes({ includePublicRepoTraffic: true })).toEqual([
      'read:user',
      'public_repo',
    ]);
    expect(
      githubOAuth.buildGitHubOAuthScopes({
        includePrivateRepos: true,
        includePublicRepoTraffic: true,
        includeGist: true,
      })
    ).toEqual(['read:user', 'repo', 'gist']);
  });

  it('handles no_token, 403 missing scope, and 200 traffic upsert gracefully', async () => {
    vi.spyOn(githubOAuth, 'getGitHubAccountProfile').mockResolvedValue({
      id: 1,
      login: 'klein',
      name: 'Klein',
      avatarUrl: '',
      htmlUrl: 'https://github.com/klein',
      scopes: ['read:user'],
      connectedAtMs: 1000,
      authMode: 'oauth_device',
    });

    // 1. no_token
    vi.spyOn(settingsModule, 'getEffectiveGithubTokenInfo').mockResolvedValueOnce({
      token: undefined,
      source: 'none',
    });
    const noTok = await githubTraffic.syncGitHubRepoTraffic('klein/pulsedeck');
    expect(noTok.status).toBe('no_token');

    // 2. 403 missing public_repo/repo scope
    vi.spyOn(settingsModule, 'getEffectiveGithubTokenInfo').mockResolvedValue({
      token: 'gho_test_token',
      source: 'oauth_device',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ message: 'Must have push access' }), {
          status: 403,
        })
      )
    );
    const forbidden = await githubTraffic.syncGitHubRepoTraffic('klein/pulsedeck');
    expect(forbidden.status).toBe('forbidden');
    expect(forbidden.missingScope).toBe(true);

    // 3. 200 OK upsert
    const onConflictMock = vi.fn().mockResolvedValue(undefined);
    const valuesMock = vi.fn().mockReturnValue({ onConflictDoUpdate: onConflictMock });
    vi.spyOn(dbModule, 'ensureSchema').mockResolvedValue(undefined);
    vi.spyOn(dbModule.db, 'insert').mockReturnValue({
      values: valuesMock,
    } as unknown as ReturnType<typeof dbModule.db.insert>);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/traffic/views')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                views: [
                  { timestamp: '2026-12-16T00:00:00Z', count: 25, uniques: 12 },
                  { timestamp: '2026-12-17T00:00:00Z', count: 30, uniques: 15 },
                ],
              }),
              { status: 200 }
            )
          );
        }
        if (url.includes('/traffic/clones')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                clones: [{ timestamp: '2026-12-17T00:00:00Z', count: 8, uniques: 5 }],
              }),
              { status: 200 }
            )
          );
        }
        return Promise.resolve(
          new Response(
            JSON.stringify([{ referrer: 'github.com', count: 18, uniques: 10 }]),
            { status: 200 }
          )
        );
      })
    );

    const synced = await githubTraffic.syncGitHubRepoTraffic('https://github.com/klein/pulsedeck');
    expect(synced.status).toBe('synced');
    expect(synced.daysUpserted).toBe(2);
    expect(synced.referrersUpserted).toBe(1);
    expect(onConflictMock).toHaveBeenCalledTimes(3);
  });
});
