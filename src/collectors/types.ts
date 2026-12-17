export type PlatformType =
  | 'npm'
  | 'npmmirror'
  | 'github_release'
  | 'dsh_market'
  | 'vscode'
  | 'openvsx';

export const PLATFORM_LABELS: Record<PlatformType, string> = {
  npm: 'npm',
  npmmirror: 'npmmirror',
  github_release: 'GitHub Releases',
  dsh_market: 'dsh-market',
  vscode: 'VS Code',
  openvsx: 'Open VSX',
};

export const PLATFORM_COLORS: Record<PlatformType, string> = {
  npm: '#E11D48',
  npmmirror: '#0EA5E9',
  github_release: '#8B5CF6',
  dsh_market: '#10B981',
  vscode: '#2563EB',
  openvsx: '#D97706',
};

export interface TargetMetadata {
  identifier: string;
  displayName: string;
  latestVersion?: string;
  iconUrl?: string;
  externalUrl?: string;
  description?: string;
  createdDate?: string; // UTC YYYY-MM-DD
  extra?: Record<string, unknown>;
}

export interface DailyPoint {
  metricDate: string; // UTC YYYY-MM-DD
  dailyDownloads: number;
  secondaryDaily?: number;
  extraJson?: Record<string, unknown>;
}

export interface SnapshotReading {
  metricDate: string; // UTC YYYY-MM-DD
  cumulativeDownloads: number;
  secondaryCumulative?: number;
  latestVersion?: string;
  iconUrl?: string;
  externalUrl?: string;
  ratingAvg?: number | null;
  ratingCount?: number | null;
  stars?: number | null;
  forks?: number | null;
  marketRank?: number | null;
  extraJson?: Record<string, unknown>;
}

export interface ReleaseRecord {
  version: string;
  tagName?: string;
  publishedDate: string; // UTC YYYY-MM-DD
  publishedAt: number; // ms
  releaseUrl?: string;
  isPrerelease?: boolean;
  notesSummary?: string;
}

export interface DshCatalogEntry {
  name: string;
  owner: string;
  repoKey: string; // lowercase owner/name
  npm: string | null;
  version: string | null;
  stars: number | null;
  downloads: number | null;
  downloadsNpm: number | null;
  downloadsNpmmirror: number | null;
  githubReleaseDownloads: number | null;
  category: string | null;
  marketRank: number | null;
  categoryRank: number | null;
  page: string | null;
  description: string | null;
}

export interface DshCatalogIndex {
  byRepo: Map<string, DshCatalogEntry>;
  byNpm: Map<string, DshCatalogEntry>;
  byName: Map<string, DshCatalogEntry>;
  totalEntries: number;
  fetchedAt: number;
}

export interface CollectorContext {
  signal?: AbortSignal;
  githubToken?: string;
  forceCatalogRefresh?: boolean;
  sharedCatalogPromise?: Promise<DshCatalogIndex>;
  githubReleasesCache?: Map<string, Promise<unknown[]>>;
}

export interface CollectorAdapter {
  readonly platform: PlatformType;
  readonly mode: 'timeseries' | 'snapshot' | 'metadata_snapshot';
  readonly defaultCountsTowardTotal: boolean;
  validateAndFetchMeta(identifier: string, ctx: CollectorContext): Promise<TargetMetadata>;
  fetchHistoryRange?(
    identifier: string,
    startDate: string,
    endDate: string,
    ctx: CollectorContext
  ): Promise<DailyPoint[]>;
  fetchDailySnapshot?(identifier: string, ctx: CollectorContext): Promise<SnapshotReading>;
  fetchReleases?(identifier: string, ctx: CollectorContext): Promise<ReleaseRecord[]>;
}
