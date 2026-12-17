import { fetchJsonWithRetry } from '../http';
import { utcToday } from '../delta-engine';
import type {
  CollectorAdapter,
  CollectorContext,
  ReleaseRecord,
  SnapshotReading,
  TargetMetadata,
} from '../types';

interface OpenVSXResponse {
  error?: string;
  namespace?: string;
  name?: string;
  displayName?: string;
  description?: string;
  version?: string;
  timestamp?: string;
  downloadCount?: number;
  averageRating?: number;
  reviewCount?: number;
  files?: {
    icon?: string;
  };
  allVersions?: Record<string, string>;
}

function splitOpenVsxId(identifier: string): { namespace: string; name: string } {
  const trimmed = identifier.trim();
  const sep = trimmed.includes('.') ? '.' : '/';
  const idx = trimmed.indexOf(sep);
  if (idx <= 0 || idx === trimmed.length - 1) {
    throw new Error(`Invalid Open VSX identifier "${identifier}". Expected "namespace.extension".`);
  }
  return {
    namespace: trimmed.slice(0, idx),
    name: trimmed.slice(idx + 1),
  };
}

export class OpenVSXAdapter implements CollectorAdapter {
  readonly platform = 'openvsx' as const;
  readonly mode = 'snapshot' as const;
  readonly defaultCountsTowardTotal = true;

  private async fetchExtension(identifier: string, ctx: CollectorContext) {
    const { namespace, name } = splitOpenVsxId(identifier);
    const url = `https://open-vsx.org/api/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}`;
    const data = await fetchJsonWithRetry<OpenVSXResponse>(url, {
      signal: ctx.signal,
      timeoutMs: 12_000,
    });
    if (data.error) {
      throw new Error(`Open VSX error for "${identifier}": ${data.error}`);
    }
    return { data, namespace, name };
  }

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const { data, namespace, name } = await this.fetchExtension(identifier, ctx);
    const fullId = `${data.namespace ?? namespace}.${data.name ?? name}`;

    return {
      identifier: fullId,
      displayName: `Open VSX · ${data.displayName ?? fullId}`,
      latestVersion: data.version,
      iconUrl: data.files?.icon,
      externalUrl: `https://open-vsx.org/extension/${namespace}/${name}`,
      description: data.description,
    };
  }

  async fetchDailySnapshot(identifier: string, ctx: CollectorContext): Promise<SnapshotReading> {
    const { data } = await this.fetchExtension(identifier, ctx);
    return {
      metricDate: utcToday(),
      cumulativeDownloads: Math.round(data.downloadCount ?? 0),
      latestVersion: data.version,
      iconUrl: data.files?.icon,
      ratingAvg: typeof data.averageRating === 'number' ? Number(data.averageRating.toFixed(2)) : null,
      ratingCount: typeof data.reviewCount === 'number' ? data.reviewCount : null,
    };
  }

  async fetchReleases(identifier: string, ctx: CollectorContext): Promise<ReleaseRecord[]> {
    const { data, namespace, name } = await this.fetchExtension(identifier, ctx);
    if (!data.version || !data.timestamp) return [];
    const publishedAt = Date.parse(data.timestamp);
    if (Number.isNaN(publishedAt)) return [];
    return [
      {
        version: data.version,
        publishedDate: data.timestamp.slice(0, 10),
        publishedAt,
        releaseUrl: `https://open-vsx.org/extension/${namespace}/${name}`,
        isPrerelease: data.version.includes('-'),
      },
    ];
  }
}
