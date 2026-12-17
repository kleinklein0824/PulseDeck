import { loadDshMarketCatalog } from '../catalog-cache';
import { utcToday } from '../delta-engine';
import { fetchJsonWithRetry } from '../http';
import type {
  CollectorAdapter,
  CollectorContext,
  DshCatalogEntry,
  DshCatalogIndex,
  SnapshotReading,
  TargetMetadata,
} from '../types';

interface DshSoPluginRecord {
  metadata?: {
    labels?: string[];
  };
  versions?: Array<{
    version?: string;
    engines?: { dsh?: string };
  }>;
}

function lookupEntry(catalog: DshCatalogIndex, identifier: string): DshCatalogEntry | undefined {
  const key = identifier.trim().toLowerCase();
  return catalog.byRepo.get(key) ?? catalog.byNpm.get(key) ?? catalog.byName.get(key);
}

async function fetchDshSoAudit(owner: string, name: string, ctx: CollectorContext) {
  if (!owner || !name) return null;
  try {
    const url = `https://cdn.dsh.so/plugin/@${encodeURIComponent(owner)}/${encodeURIComponent(name)}.json`;
    const data = await fetchJsonWithRetry<DshSoPluginRecord>(url, {
      signal: ctx.signal,
      timeoutMs: 5_000,
      maxRetries: 1,
    });
    return {
      labels: data.metadata?.labels ?? [],
      enginesDsh: data.versions?.[0]?.engines?.dsh ?? null,
    };
  } catch {
    return null;
  }
}

export class DshMarketAdapter implements CollectorAdapter {
  readonly platform = 'dsh_market' as const;
  readonly mode = 'metadata_snapshot' as const;
  /** Anti-double-counting: dsh-market catalog 30d numbers already aggregate npm + npmmirror */
  readonly defaultCountsTowardTotal = false;

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const catalog = await loadDshMarketCatalog(ctx);
    const entry = lookupEntry(catalog, identifier);
    if (!entry) {
      throw new Error(
        `Plugin "${identifier}" was not found in awesome-dsh-plugin catalog (${catalog.totalEntries} entries).`
      );
    }

    return {
      identifier: entry.repoKey || identifier,
      displayName: `dsh-market · ${entry.name}`,
      latestVersion: entry.version ?? undefined,
      externalUrl: entry.page ?? `https://awesome-dsh-plugin.com`,
      description: entry.description ?? undefined,
      extra: {
        category: entry.category,
        npm: entry.npm,
        marketRank: entry.marketRank,
      },
    };
  }

  async fetchDailySnapshot(identifier: string, ctx: CollectorContext): Promise<SnapshotReading> {
    const catalog = await loadDshMarketCatalog(ctx);
    const entry = lookupEntry(catalog, identifier);
    if (!entry) {
      throw new Error(`Plugin "${identifier}" not found in dsh-market catalog.`);
    }

    const audit = await fetchDshSoAudit(entry.owner, entry.name, ctx);

    return {
      metricDate: utcToday(),
      // Stored on this metadata target for 30d reconciliation, excluded from Project Total
      cumulativeDownloads: entry.downloads ?? 0,
      latestVersion: entry.version ?? undefined,
      externalUrl: entry.page ?? undefined,
      stars: entry.stars,
      marketRank: entry.marketRank,
      extraJson: {
        category: entry.category,
        categoryRank: entry.categoryRank,
        totalCatalogPlugins: catalog.totalEntries,
        catalog30dTotal: entry.downloads,
        catalog30dNpm: entry.downloadsNpm,
        catalog30dMirror: entry.downloadsNpmmirror,
        catalogGithubReleases: entry.githubReleaseDownloads,
        npmPackage: entry.npm,
        dshSoAuditLabels: audit?.labels ?? [],
        enginesDsh: audit?.enginesDsh ?? null,
      },
    };
  }
}
