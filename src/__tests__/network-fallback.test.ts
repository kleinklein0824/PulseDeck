import { afterEach, describe, expect, it, vi } from 'vitest';
import { NpmAdapter } from '@/collectors/adapters/npm';
import { resolveEffectiveProxyUrl, rewriteGithubApiUrl } from '@/lib/settings';

describe('Proxy & GitHub API base resolution', () => {
  it('resolves proxy URLs according to proxyMode precedence', () => {
    expect(
      resolveEffectiveProxyUrl(
        'direct',
        'http://127.0.0.1:7890',
        'http://127.0.0.1:10809',
        'http://127.0.0.1:8888'
      )
    ).toBeNull();

    expect(
      resolveEffectiveProxyUrl(
        'manual',
        'http://127.0.0.1:7890/',
        'http://127.0.0.1:10809',
        null
      )
    ).toBe('http://127.0.0.1:7890');

    expect(resolveEffectiveProxyUrl('manual', '', 'http://127.0.0.1:10809', null)).toBeNull();

    expect(
      resolveEffectiveProxyUrl('auto', '', 'http://127.0.0.1:10809', 'http://127.0.0.1:8888')
    ).toBe('http://127.0.0.1:10809');

    expect(resolveEffectiveProxyUrl('auto', '', '', 'http://127.0.0.1:8888')).toBe(
      'http://127.0.0.1:8888'
    );

    expect(resolveEffectiveProxyUrl('auto', '', '', '')).toBeNull();
  });

  it('rewrites api.github.com URLs when a custom mirror base is configured', () => {
    expect(rewriteGithubApiUrl('https://api.github.com/repos/foo/bar')).toBe(
      'https://api.github.com/repos/foo/bar'
    );
    expect(
      rewriteGithubApiUrl(
        'https://api.github.com/repos/foo/bar/releases?page=1',
        'https://gh-api.example.com/'
      )
    ).toBe('https://gh-api.example.com/repos/foo/bar/releases?page=1');
    expect(
      rewriteGithubApiUrl('https://registry.npmjs.org/dsh-market', 'https://gh-api.example.com')
    ).toBe('https://registry.npmjs.org/dsh-market');
  });
});

describe('NpmAdapter domestic npmmirror fallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('falls back to registry.npmmirror.com when registry.npmjs.org network fails', async () => {
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith('https://registry.npmjs.org/')) {
        throw new TypeError('fetch failed: connect ETIMEDOUT');
      }
      if (url.startsWith('https://registry.npmmirror.com/')) {
        return new Response(
          JSON.stringify({
            name: 'dsh-market',
            description: 'Demo mirror fallback package',
            'dist-tags': { latest: '1.2.3' },
            time: {
              created: '2025-01-01T00:00:00.000Z',
              '1.2.3': '2026-10-01T08:00:00.000Z',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    vi.stubGlobal('fetch', mockFetch);

    const adapter = new NpmAdapter();
    const meta = await adapter.validateAndFetchMeta('dsh-market', {});
    expect(meta.identifier).toBe('dsh-market');
    expect(meta.latestVersion).toBe('1.2.3');
    expect(meta.createdDate).toBe('2025-01-01');

    const releases = await adapter.fetchReleases('dsh-market', {});
    expect(releases).toHaveLength(1);
    expect(releases[0].version).toBe('1.2.3');
  });

  it('does not fall back to npmmirror on explicit HTTP 404', async () => {
    const calledUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);
      return new Response('Not Found', { status: 404, statusText: 'Not Found' });
    });

    vi.stubGlobal('fetch', mockFetch);

    const adapter = new NpmAdapter();
    await expect(adapter.validateAndFetchMeta('nonexistent-pkg-xyz-404', {})).rejects.toThrow(
      /HTTP 404/
    );
    expect(calledUrls).toHaveLength(1);
    expect(calledUrls[0]).toContain('registry.npmjs.org');
  });
});
