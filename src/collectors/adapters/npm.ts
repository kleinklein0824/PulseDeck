import { fetchJsonWithRetry, HttpError } from '../http';
import { splitDateRange, utcDaysAgo } from '../delta-engine';
import type {
  CollectorAdapter,
  CollectorContext,
  DailyPoint,
  ReleaseRecord,
  TargetMetadata,
} from '../types';

interface NpmRegistryResponse {
  name?: string;
  description?: string;
  'dist-tags'?: { latest?: string };
  time?: Record<string, string>;
  homepage?: string;
}

interface NpmRangeResponse {
  downloads?: Array<{ day: string; downloads: number }>;
}

/**
 * Encodes a package name for registry.npmjs.org (scoped packages use %40scope%2Fname).
 */
export function encodeNpmRegistryName(pkg: string): string {
  return encodeURIComponent(pkg.trim());
}

/**
 * Formats a package name for api.npmjs.org/downloads/range (keeps slash for @scope/name).
 */
export function formatNpmDownloadsPath(pkg: string): string {
  const trimmed = pkg.trim();
  if (trimmed.startsWith('@') && trimmed.includes('/')) {
    const [scope, name] = trimmed.split('/', 2);
    return `@${encodeURIComponent(scope.slice(1))}/${encodeURIComponent(name)}`;
  }
  return encodeURIComponent(trimmed);
}

export async function fetchNpmRegistryMeta(
  pkg: string,
  ctx: CollectorContext
): Promise<NpmRegistryResponse> {
  const encoded = encodeNpmRegistryName(pkg);
  try {
    return await fetchJsonWithRetry<NpmRegistryResponse>(
      `https://registry.npmjs.org/${encoded}`,
      {
        signal: ctx.signal,
        timeoutMs: 10_000,
        maxRetries: 1,
      }
    );
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) {
      throw err;
    }
    return await fetchJsonWithRetry<NpmRegistryResponse>(
      `https://registry.npmmirror.com/${encoded}`,
      {
        signal: ctx.signal,
        timeoutMs: 10_000,
        maxRetries: 1,
      }
    );
  }
}

export class NpmAdapter implements CollectorAdapter {
  readonly platform = 'npm' as const;
  readonly mode = 'timeseries' as const;
  readonly defaultCountsTowardTotal = true;

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const pkg = identifier.trim();
    const data = await fetchNpmRegistryMeta(pkg, ctx);

    const createdIso = data.time?.created;
    return {
      identifier: data.name ?? pkg,
      displayName: `npm · ${data.name ?? pkg}`,
      latestVersion: data['dist-tags']?.latest,
      externalUrl: `https://www.npmjs.com/package/${pkg}`,
      description: data.description,
      createdDate: createdIso ? createdIso.slice(0, 10) : utcDaysAgo(365),
    };
  }

  async fetchHistoryRange(
    identifier: string,
    startDate: string,
    endDate: string,
    ctx: CollectorContext
  ): Promise<DailyPoint[]> {
    const pkgPath = formatNpmDownloadsPath(identifier);
    const segments = splitDateRange(startDate, endDate, 365);
    const points: DailyPoint[] = [];

    for (const seg of segments) {
      const url = `https://api.npmjs.org/downloads/range/${seg.start}:${seg.end}/${pkgPath}`;
      try {
        const res = await fetchJsonWithRetry<NpmRangeResponse>(url, {
          signal: ctx.signal,
          timeoutMs: 18_000,
        });
        for (const row of res.downloads ?? []) {
          if (row.day && typeof row.downloads === 'number') {
            points.push({
              metricDate: row.day,
              dailyDownloads: Math.max(0, row.downloads),
            });
          }
        }
      } catch (err) {
        // Older windows before package creation can return 404; ignore empty range segments
        const msg = err instanceof Error ? err.message : '';
        if (!msg.includes('HTTP 404')) {
          throw err;
        }
      }
    }

    return points;
  }

  async fetchReleases(identifier: string, ctx: CollectorContext): Promise<ReleaseRecord[]> {
    const pkg = identifier.trim();
    const data = await fetchNpmRegistryMeta(pkg, ctx);

    const releases: ReleaseRecord[] = [];
    for (const [ver, iso] of Object.entries(data.time ?? {})) {
      if (ver === 'created' || ver === 'modified' || !iso) continue;
      const publishedAt = Date.parse(iso);
      if (Number.isNaN(publishedAt)) continue;
      releases.push({
        version: ver,
        publishedDate: iso.slice(0, 10),
        publishedAt,
        releaseUrl: `https://www.npmjs.com/package/${pkg}/v/${ver}`,
        isPrerelease: ver.includes('-'),
      });
    }

    releases.sort((a, b) => b.publishedAt - a.publishedAt);
    return releases.slice(0, 100);
  }
}
