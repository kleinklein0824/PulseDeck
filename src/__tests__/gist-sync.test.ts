import { afterEach, describe, expect, it, vi } from 'vitest';
import * as githubOAuth from '@/lib/github-oauth';
import * as gistSync from '@/lib/gist-sync';

describe('Private GitHub Gist Config Sync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('serializes valid config payload and excludes sensitive fields', () => {
    const payload = gistSync.serializeGistConfigPayload({
      projects: [
        {
          slug: 'pulsedeck',
          name: 'PulseDeck',
          repoUrl: 'https://github.com/klein/pulsedeck',
        },
      ],
      targets: [
        {
          projectSlug: 'pulsedeck',
          platform: 'npm',
          identifier: 'pulsedeck',
          displayName: 'npm · pulsedeck',
          countsTowardTotal: true,
        },
      ],
      growthAnnotations: [
        {
          projectSlug: 'pulsedeck',
          eventDate: '2026-12-01',
          category: 'launch',
          title: 'v0.4.0 Launch',
        },
      ],
      preferences: {
        themePalette: 'apple-blue',
        accountHandles: {
          npmUsername: 'klein',
        },
      },
    });

    const parsed = gistSync.GistConfigPayloadSchema.parse(payload);
    expect(parsed.schemaVersion).toBe('1.0');
    expect(parsed.projects).toHaveLength(1);
    expect(parsed.targets).toHaveLength(1);

    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('github_token');
    expect(serialized).not.toContain('github_oauth_token');
    expect(serialized).not.toContain('alertRules');
    expect(serialized).not.toContain('destination');
  });

  it('rejects malformed schema versions', () => {
    expect(() =>
      gistSync.GistConfigPayloadSchema.parse({
        schemaVersion: '2.0',
        appVersion: '0.4.0',
        exportedAt: new Date().toISOString(),
        projects: [],
        targets: [],
      })
    ).toThrow();
  });

  it('creates a private gist (public: false) when pushing for the first time and surfaces scope errors', async () => {
    vi.spyOn(githubOAuth, 'getGistSyncMeta').mockResolvedValue({
      gistId: null,
      gistUrl: null,
      lastPushedAtMs: null,
      lastPulledAtMs: null,
    });
    const saveMetaSpy = vi.spyOn(githubOAuth, 'saveGistSyncMeta').mockResolvedValue();
    vi.spyOn(githubOAuth, 'getAccountDiscoveryHandles').mockResolvedValue({
      npmUsername: 'klein',
      vscodePublisher: '',
      openvsxNamespace: '',
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'gist_abc123',
            html_url: 'https://gist.github.com/klein/gist_abc123',
            public: false,
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ message: 'Resource not accessible by integration' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        )
      );
    vi.stubGlobal('fetch', fetchMock);

    const res = await gistSync.pushConfigToPrivateGist({ githubToken: 'gho_test_token' });
    expect(res.gistId).toBe('gist_abc123');
    expect(saveMetaSpy).toHaveBeenCalledTimes(1);

    const [, firstInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    const sentBody = JSON.parse(String(firstInit.body)) as { public: boolean };
    expect(sentBody.public).toBe(false);

    await expect(
      gistSync.pushConfigToPrivateGist({ githubToken: 'gho_no_gist_scope' })
    ).rejects.toThrow(/gist 权限/);
  });

  it('uses PATCH /gists/{id} when gistId already exists in metadata', async () => {
    vi.spyOn(githubOAuth, 'getGistSyncMeta').mockResolvedValue({
      gistId: 'existing_gist_999',
      gistUrl: 'https://gist.github.com/klein/existing_gist_999',
      lastPushedAtMs: 1000,
      lastPulledAtMs: null,
    });
    vi.spyOn(githubOAuth, 'saveGistSyncMeta').mockResolvedValue();
    vi.spyOn(githubOAuth, 'getAccountDiscoveryHandles').mockResolvedValue({
      npmUsername: 'klein',
      vscodePublisher: '',
      openvsxNamespace: '',
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'existing_gist_999',
          html_url: 'https://gist.github.com/klein/existing_gist_999',
          public: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await gistSync.pushConfigToPrivateGist({ githubToken: 'gho_test_token' });
    expect(res.gistId).toBe('existing_gist_999');

    const [reqUrl, reqInit] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(reqUrl).toContain('/gists/existing_gist_999');
    expect(reqInit.method).toBe('PATCH');
  });
});
