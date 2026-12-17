import { fetchJsonWithRetry } from '../http';
import { utcToday } from '../delta-engine';
import type {
  CollectorAdapter,
  CollectorContext,
  ReleaseRecord,
  SnapshotReading,
  TargetMetadata,
} from '../types';

interface VsCodeQueryResponse {
  results?: Array<{
    extensions?: Array<{
      extensionName?: string;
      displayName?: string;
      shortDescription?: string;
      publisher?: { publisherName?: string; displayName?: string };
      versions?: Array<{
        version: string;
        lastUpdated?: string;
        files?: Array<{ assetType: string; source: string }>;
      }>;
      statistics?: Array<{ statisticName: string; value: number }>;
    }>;
  }>;
}

const VSCODE_GALLERY_URL =
  'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery';

export function parseVSCodeStats(
  stats?: Array<{ statisticName: string; value: number }>
): {
  installs: number;
  updates: number;
  ratingAvg: number | null;
  ratingCount: number | null;
} {
  const map = new Map<string, number>();
  for (const s of stats ?? []) {
    map.set(s.statisticName, s.value);
  }
  return {
    installs: Math.round(map.get('install') ?? 0),
    updates: Math.round(map.get('updateCount') ?? 0),
    ratingAvg: map.has('averagerating') ? Number(map.get('averagerating')!.toFixed(2)) : null,
    ratingCount: map.has('ratingcount') ? Math.round(map.get('ratingcount')!) : null,
  };
}

export class VSCodeMarketplaceAdapter implements CollectorAdapter {
  readonly platform = 'vscode' as const;
  readonly mode = 'snapshot' as const;
  readonly defaultCountsTowardTotal = true;

  private async queryExtension(identifier: string, ctx: CollectorContext) {
    const extId = identifier.trim();
    const res = await fetchJsonWithRetry<VsCodeQueryResponse>(VSCODE_GALLERY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json;api-version=7.1-preview.1',
      },
      body: JSON.stringify({
        filters: [
          {
            criteria: [{ filterType: 7, value: extId }],
            pageNumber: 1,
            pageSize: 1,
          },
        ],
        assetTypes: [],
        // 0x1 (IncludeVersions) | 0x2 (IncludeFiles) | 0x100 (IncludeStatistics)
        flags: 0x1 | 0x2 | 0x100,
      }),
      signal: ctx.signal,
      timeoutMs: 12_000,
    });

    const ext = res.results?.[0]?.extensions?.[0];
    if (!ext) {
      throw new Error(`VS Code extension "${extId}" not found on Marketplace.`);
    }
    return ext;
  }

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const ext = await this.queryExtension(identifier, ctx);
    const pub = ext.publisher?.publisherName ?? identifier.split('.')[0];
    const name = ext.extensionName ?? identifier.split('.')[1];
    const fullId = `${pub}.${name}`;
    const latestVer = ext.versions?.[0];
    const iconFile = latestVer?.files?.find(
      (f) => f.assetType === 'Microsoft.VisualStudio.Services.Icons.Default'
    );

    return {
      identifier: fullId,
      displayName: `VS Code · ${ext.displayName ?? fullId}`,
      latestVersion: latestVer?.version,
      iconUrl: iconFile?.source,
      externalUrl: `https://marketplace.visualstudio.com/items?itemName=${encodeURIComponent(fullId)}`,
      description: ext.shortDescription,
    };
  }

  async fetchDailySnapshot(identifier: string, ctx: CollectorContext): Promise<SnapshotReading> {
    const ext = await this.queryExtension(identifier, ctx);
    const stats = parseVSCodeStats(ext.statistics);
    const latestVer = ext.versions?.[0];
    const iconFile = latestVer?.files?.find(
      (f) => f.assetType === 'Microsoft.VisualStudio.Services.Icons.Default'
    );

    return {
      metricDate: utcToday(),
      cumulativeDownloads: stats.installs,
      secondaryCumulative: stats.updates,
      latestVersion: latestVer?.version,
      iconUrl: iconFile?.source,
      ratingAvg: stats.ratingAvg,
      ratingCount: stats.ratingCount,
      extraJson: {
        installs: stats.installs,
        updateCount: stats.updates,
        totalWithUpdates: stats.installs + stats.updates,
      },
    };
  }

  async fetchReleases(identifier: string, ctx: CollectorContext): Promise<ReleaseRecord[]> {
    const ext = await this.queryExtension(identifier, ctx);
    const pub = ext.publisher?.publisherName ?? identifier.split('.')[0];
    const name = ext.extensionName ?? identifier.split('.')[1];
    const fullId = `${pub}.${name}`;

    const releases: ReleaseRecord[] = [];
    for (const v of ext.versions ?? []) {
      if (!v.version || !v.lastUpdated) continue;
      const publishedAt = Date.parse(v.lastUpdated);
      if (Number.isNaN(publishedAt)) continue;
      releases.push({
        version: v.version,
        publishedDate: v.lastUpdated.slice(0, 10),
        publishedAt,
        releaseUrl: `https://marketplace.visualstudio.com/items?itemName=${encodeURIComponent(fullId)}`,
        isPrerelease: v.version.includes('-'),
      });
    }
    return releases.slice(0, 50);
  }
}
