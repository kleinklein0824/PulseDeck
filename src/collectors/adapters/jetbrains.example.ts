import { fetchJsonWithRetry } from '../http';
import { utcToday } from '../delta-engine';
import type {
  CollectorAdapter,
  CollectorContext,
  SnapshotReading,
  TargetMetadata,
} from '../types';

/**
 * Reference Extension Adapter for JetBrains Marketplace.
 * Demonstrates zero-intrusion extensibility: register this in `src/collectors/registry.ts`
 * and add `'jetbrains'` to `PlatformType` to enable JetBrains plugin tracking.
 */
interface JetBrainsPluginResponse {
  id: number;
  name: string;
  downloads?: number;
  rating?: { meanRating?: number; votesCount?: number };
  link?: string;
}

export class JetBrainsAdapterExample implements Omit<CollectorAdapter, 'platform'> {
  readonly platform = 'jetbrains' as const;
  readonly mode = 'snapshot' as const;
  readonly defaultCountsTowardTotal = true;

  async validateAndFetchMeta(
    identifier: string,
    ctx: CollectorContext
  ): Promise<TargetMetadata> {
    const data = await fetchJsonWithRetry<JetBrainsPluginResponse>(
      `https://plugins.jetbrains.com/api/plugins/${encodeURIComponent(identifier)}`,
      { signal: ctx.signal, timeoutMs: 12_000 }
    );
    return {
      identifier: String(data.id),
      displayName: `JetBrains · ${data.name}`,
      externalUrl: `https://plugins.jetbrains.com/plugin/${data.id}`,
    };
  }

  async fetchDailySnapshot(identifier: string, ctx: CollectorContext): Promise<SnapshotReading> {
    const data = await fetchJsonWithRetry<JetBrainsPluginResponse>(
      `https://plugins.jetbrains.com/api/plugins/${encodeURIComponent(identifier)}`,
      { signal: ctx.signal, timeoutMs: 12_000 }
    );
    return {
      metricDate: utcToday(),
      cumulativeDownloads: data.downloads ?? 0,
      ratingAvg: data.rating?.meanRating ?? null,
      ratingCount: data.rating?.votesCount ?? null,
    };
  }
}
