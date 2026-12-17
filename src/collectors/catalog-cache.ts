import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db, ensureSchema, getResolvedDataDir } from '@/db';
import { catalogCacheMeta } from '@/db/schema';
import { fetchWithRetry } from './http';
import type { CollectorContext, DshCatalogEntry, DshCatalogIndex } from './types';

const AWESOME_DSH_URL = 'https://awesome-dsh-plugin.com/plugins.json';
const SOURCE_KEY = 'awesome-dsh-plugins-json';
const FRESH_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

function getCompactCacheFile(): string {
  return path.join(getResolvedDataDir(), 'dsh-catalog-index.json');
}

interface RawAwesomePlugin {
  name?: string;
  owner?: string;
  url?: string;
  page?: string;
  category?: string | string[];
  description?: Record<string, string>;
  npm?: string | null;
  version?: string | null;
  stars?: number | null;
  downloads?: number | null;
  downloadsNpm?: number | null;
  downloadsNpmmirror?: number | null;
  githubReleaseDownloads?: number | null;
}

interface RawAwesomeCatalog {
  plugins?: RawAwesomePlugin[];
}

function extractRepoKey(rawUrl?: string, owner?: string, name?: string): string {
  if (rawUrl) {
    const match = rawUrl.match(/github\.com\/([^/]+\/[^/?#]+)/i);
    if (match) {
      return match[1].replace(/\.git$/i, '').toLowerCase();
    }
  }
  if (owner && name) {
    return `${owner}/${name}`.toLowerCase();
  }
  return (name ?? '').toLowerCase();
}

function buildIndexFromEntries(entries: DshCatalogEntry[], fetchedAt: number): DshCatalogIndex {
  const byRepo = new Map<string, DshCatalogEntry>();
  const byNpm = new Map<string, DshCatalogEntry>();
  const byName = new Map<string, DshCatalogEntry>();

  for (const entry of entries) {
    if (entry.repoKey) {
      byRepo.set(entry.repoKey, entry);
    }
    if (entry.npm) {
      byNpm.set(entry.npm.toLowerCase(), entry);
    }
    if (entry.name) {
      const existing = byName.get(entry.name.toLowerCase());
      if (!existing || (entry.downloads ?? -1) > (existing.downloads ?? -1)) {
        byName.set(entry.name.toLowerCase(), entry);
      }
    }
  }

  return {
    byRepo,
    byNpm,
    byName,
    totalEntries: entries.length,
    fetchedAt,
  };
}

function readCompactCache(): { entries: DshCatalogEntry[]; fetchedAt: number } | null {
  try {
    const cacheFile = getCompactCacheFile();
    if (!fs.existsSync(cacheFile)) return null;
    const raw = JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as {
      fetchedAt?: number;
      entries?: DshCatalogEntry[];
    };
    if (!Array.isArray(raw.entries) || typeof raw.fetchedAt !== 'number') return null;
    return { entries: raw.entries, fetchedAt: raw.fetchedAt };
  } catch {
    return null;
  }
}

function writeCompactCache(entries: DshCatalogEntry[], fetchedAt: number) {
  try {
    const cacheFile = getCompactCacheFile();
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify({ fetchedAt, entries }), 'utf8');
  } catch {
    // Non-fatal in read-only serverless environments
  }
}

function parseAndRankCatalog(raw: RawAwesomeCatalog): DshCatalogEntry[] {
  const list = Array.isArray(raw.plugins) ? raw.plugins : [];

  const normalized: DshCatalogEntry[] = list.map((p) => {
    const category = Array.isArray(p.category)
      ? (p.category[0] ?? null)
      : (p.category ?? null);
    const desc =
      p.description?.en ?? p.description?.zh ?? Object.values(p.description ?? {})[0] ?? null;
    const repoKey = extractRepoKey(p.url, p.owner, p.name);

    return {
      name: p.name ?? '',
      owner: p.owner ?? '',
      repoKey,
      npm: p.npm ?? null,
      version: p.version ?? null,
      stars: typeof p.stars === 'number' ? p.stars : null,
      downloads: typeof p.downloads === 'number' ? p.downloads : null,
      downloadsNpm: typeof p.downloadsNpm === 'number' ? p.downloadsNpm : null,
      downloadsNpmmirror: typeof p.downloadsNpmmirror === 'number' ? p.downloadsNpmmirror : null,
      githubReleaseDownloads:
        typeof p.githubReleaseDownloads === 'number' ? p.githubReleaseDownloads : null,
      category,
      marketRank: null,
      categoryRank: null,
      page: p.page ?? null,
      description: desc,
    };
  });

  // Sort by 30d downloads descending (nulls at bottom) to assign global & category ranks
  const sorted = [...normalized].sort((a, b) => {
    const da = a.downloads ?? -1;
    const db = b.downloads ?? -1;
    if (db !== da) return db - da;
    return (b.stars ?? -1) - (a.stars ?? -1);
  });

  const catCounters = new Map<string, number>();
  sorted.forEach((item, idx) => {
    if (item.downloads !== null) {
      item.marketRank = idx + 1;
      if (item.category) {
        const nextCatRank = (catCounters.get(item.category) ?? 0) + 1;
        catCounters.set(item.category, nextCatRank);
        item.categoryRank = nextCatRank;
      }
    }
  });

  return sorted;
}

async function fetchCatalogUncached(ctx: CollectorContext): Promise<DshCatalogIndex> {
  await ensureSchema();
  const cached = readCompactCache();
  if (
    cached &&
    !ctx.forceCatalogRefresh &&
    Date.now() - cached.fetchedAt < FRESH_TTL_MS
  ) {
    return buildIndexFromEntries(cached.entries, cached.fetchedAt);
  }

  const [meta] = await db
    .select()
    .from(catalogCacheMeta)
    .where(eq(catalogCacheMeta.sourceKey, SOURCE_KEY))
    .limit(1);

  const headers: Record<string, string> = {};
  if (meta?.etag && cached && !ctx.forceCatalogRefresh) {
    headers['If-None-Match'] = meta.etag;
  }

  try {
    const res = await fetchWithRetry(AWESOME_DSH_URL, {
      headers,
      timeoutMs: 60_000,
      maxRetries: 2,
      acceptNotModified: true,
      signal: ctx.signal,
    });

    const nowMs = Date.now();

    if (res.status === 304 && cached) {
      await db
        .insert(catalogCacheMeta)
        .values({
          sourceKey: SOURCE_KEY,
          url: AWESOME_DSH_URL,
          etag: meta?.etag ?? null,
          lastModified: meta?.lastModified ?? null,
          itemCount: cached.entries.length,
          lastCheckedAt: new Date(nowMs),
        })
        .onConflictDoUpdate({
          target: catalogCacheMeta.sourceKey,
          set: { lastCheckedAt: new Date(nowMs) },
        });

      writeCompactCache(cached.entries, nowMs);
      return buildIndexFromEntries(cached.entries, nowMs);
    }

    const rawJson = (await res.json()) as RawAwesomeCatalog;
    const entries = parseAndRankCatalog(rawJson);
    const etag = res.headers.get('etag');
    const lastModified = res.headers.get('last-modified');

    writeCompactCache(entries, nowMs);

    await db
      .insert(catalogCacheMeta)
      .values({
        sourceKey: SOURCE_KEY,
        url: AWESOME_DSH_URL,
        etag,
        lastModified,
        itemCount: entries.length,
        lastCheckedAt: new Date(nowMs),
        lastChangedAt: new Date(nowMs),
      })
      .onConflictDoUpdate({
        target: catalogCacheMeta.sourceKey,
        set: {
          etag,
          lastModified,
          itemCount: entries.length,
          lastCheckedAt: new Date(nowMs),
          lastChangedAt: new Date(nowMs),
        },
      });

    return buildIndexFromEntries(entries, nowMs);
  } catch (err) {
    if (cached) {
      return buildIndexFromEntries(cached.entries, cached.fetchedAt);
    }
    throw err;
  }
}

/**
 * Loads the ~22MB awesome-dsh-plugin catalog at most once per sync batch / context.
 */
export function loadDshMarketCatalog(ctx: CollectorContext = {}): Promise<DshCatalogIndex> {
  if (!ctx.sharedCatalogPromise) {
    ctx.sharedCatalogPromise = fetchCatalogUncached(ctx);
  }
  return ctx.sharedCatalogPromise;
}
