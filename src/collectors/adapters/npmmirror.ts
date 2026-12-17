import { fetchJsonWithRetry } from '../http';
import { splitDateRange } from '../delta-engine';
import { encodeNpmRegistryName, formatNpmDownloadsPath } from './npm';
import type {
  CollectorAdapter,
  CollectorContext,
  DailyPoint,
  TargetMetadata,
} from '../types';

interface NpmMirrorRangeResponse {
  downloads?: Array<{ day: string; downloads: number }>;
  versions?: Record<string, Array<{ day: string; downloads: number }>>;
}

interface NpmMirrorPkgMeta {
  name?: string;
  description?: string;
  'dist-tags'?: { latest?: string };
}

/**
 * Converts npmmirror's { version: [{ day, downloads }] } into per-day Top-10 version map.
 */
export function invertNpmMirrorVersions(
  versions?: Record<string, Array<{ day: string; downloads: number }>>
): Map<string, Record<string, number>> {
  const byDay = new Map<string, Array<[string, number]>>();
  if (!versions) return new Map();

  for (const [ver, rows] of Object.entries(versions)) {
    for (const row of rows ?? []) {
      if (!row.day || typeof row.downloads !== 'number' || row.downloads <= 0) continue;
      const list = byDay.get(row.day) ?? [];
      list.push([ver, row.downloads]);
      byDay.set(row.day, list);
    }
  }

  const result = new Map<string, Record<string, number>>();
  for (const [day, pairs] of byDay.entries()) {
    pairs.sort((a, b) => b[1] - a[1]);
    const topObj: Record<string, number> = {};
    for (const [ver, count] of pairs.slice(0, 10)) {
      topObj[ver] = count;
    }
    result.set(day, topObj);
  }
  return result;
}

export class NpmMirrorAdapter implements CollectorAdapter {
  readonly platform = 'npmmirror' as const;
  readonly mode = 'timeseries' as const;
  readonly defaultCountsTowardTotal = true;

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const pkg = identifier.trim();
    const url = `https://registry.npmmirror.com/${encodeNpmRegistryName(pkg)}`;
    const data = await fetchJsonWithRetry<NpmMirrorPkgMeta>(url, {
      signal: ctx.signal,
      timeoutMs: 12_000,
    });

    return {
      identifier: data.name ?? pkg,
      displayName: `npmmirror · ${data.name ?? pkg}`,
      latestVersion: data['dist-tags']?.latest,
      externalUrl: `https://npmmirror.com/package/${pkg}`,
      description: data.description,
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
      const url = `https://registry.npmmirror.com/downloads/range/${seg.start}:${seg.end}/${pkgPath}`;
      try {
        const res = await fetchJsonWithRetry<NpmMirrorRangeResponse>(url, {
          signal: ctx.signal,
          timeoutMs: 15_000,
        });
        const versionByDay = invertNpmMirrorVersions(res.versions);
        for (const row of res.downloads ?? []) {
          if (!row.day || typeof row.downloads !== 'number') continue;
          const verMap = versionByDay.get(row.day);
          points.push({
            metricDate: row.day,
            dailyDownloads: Math.max(0, row.downloads),
            extraJson: verMap ? { versions: verMap } : undefined,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (!msg.includes('HTTP 404')) {
          throw err;
        }
      }
    }

    return points;
  }
}
