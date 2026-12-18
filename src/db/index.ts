import fs from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

/**
 * Loads .env.local for standalone CLI scripts (tsx) where Next.js doesn't inject env automatically.
 */
function loadLocalEnvIfNeeded() {
  if (process.env.DATABASE_URL || process.env.PULSEDECK_DESKTOP === '1') return;
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.resolve(/*turbopackIgnore: true*/ process.cwd(), filename);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!(key in process.env)) {
        process.env[key] = val;
      }
    }
  }
}

loadLocalEnvIfNeeded();

const globalForDb = globalThis as unknown as {
  __libsqlClient?: Client;
  __drizzleDb?: LibSQLDatabase<typeof schema>;
  __schemaReadyPromise?: Promise<void>;
};

export function getResolvedDataDir(): string {
  const dir =
    process.env.PULSEDECK_DATA_DIR ||
    path.join(/*turbopackIgnore: true*/ process.cwd(), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getResolvedDbPath(): string {
  const url = process.env.DATABASE_URL;
  if (url && url.startsWith('file:')) {
    const rawFile = url.slice('file:'.length);
    return path.isAbsolute(rawFile)
      ? rawFile
      : path.resolve(/*turbopackIgnore: true*/ process.cwd(), rawFile);
  }
  return path.join(getResolvedDataDir(), 'monitor.db');
}

function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url || url.startsWith('file:')) {
    const absPath = getResolvedDbPath();
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    return `file:${absPath}`;
  }
  return url;
}

export function getClient(): Client {
  if (!globalForDb.__libsqlClient) {
    const url = getDatabaseUrl();
    const authToken = process.env.DATABASE_AUTH_TOKEN || undefined;
    globalForDb.__libsqlClient = createClient({
      url,
      authToken,
    });
  }
  return globalForDb.__libsqlClient;
}

export const db: LibSQLDatabase<typeof schema> = (() => {
  if (!globalForDb.__drizzleDb) {
    globalForDb.__drizzleDb = drizzle(getClient(), { schema });
  }
  return globalForDb.__drizzleDb;
})();

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  repo_url TEXT,
  homepage_url TEXT,
  is_public INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_slug ON projects(slug);

CREATE TABLE IF NOT EXISTS targets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  platform TEXT NOT NULL,
  identifier TEXT NOT NULL,
  display_name TEXT NOT NULL,
  counts_toward_total INTEGER NOT NULL DEFAULT 1,
  config_json TEXT,
  latest_version TEXT,
  latest_cumulative INTEGER NOT NULL DEFAULT 0,
  latest_secondary_cumulative INTEGER NOT NULL DEFAULT 0,
  latest_rating_avg REAL,
  latest_rating_count INTEGER,
  latest_stars INTEGER,
  latest_market_rank INTEGER,
  external_url TEXT,
  icon_url TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  backfill_completed INTEGER NOT NULL DEFAULT 0,
  last_synced_at INTEGER,
  last_sync_status TEXT NOT NULL DEFAULT 'pending',
  last_sync_error TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_targets_proj_plat_id ON targets(project_id, platform, identifier);
CREATE INDEX IF NOT EXISTS idx_targets_project_id ON targets(project_id);
CREATE INDEX IF NOT EXISTS idx_targets_enabled ON targets(enabled);

CREATE TABLE IF NOT EXISTS daily_metrics (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  metric_date TEXT NOT NULL,
  daily_downloads INTEGER NOT NULL DEFAULT 0,
  cumulative_downloads INTEGER,
  secondary_daily INTEGER NOT NULL DEFAULT 0,
  secondary_cumulative INTEGER,
  rating_avg REAL,
  rating_count INTEGER,
  stars INTEGER,
  forks INTEGER,
  market_rank INTEGER,
  extra_json TEXT,
  is_baseline INTEGER NOT NULL DEFAULT 0,
  is_interpolated INTEGER NOT NULL DEFAULT 0,
  raw_delta INTEGER,
  anomaly_flag TEXT,
  captured_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_metrics_target_date ON daily_metrics(target_id, metric_date);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_date ON daily_metrics(metric_date);
CREATE INDEX IF NOT EXISTS idx_daily_metrics_target_date_desc ON daily_metrics(target_id, metric_date);

CREATE TABLE IF NOT EXISTS release_events (
  id TEXT PRIMARY KEY,
  target_id TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  tag_name TEXT,
  published_date TEXT NOT NULL,
  published_at INTEGER NOT NULL,
  release_url TEXT,
  is_prerelease INTEGER NOT NULL DEFAULT 0,
  notes_summary TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_release_target_version ON release_events(target_id, version);
CREATE INDEX IF NOT EXISTS idx_release_published_date ON release_events(published_date);

CREATE TABLE IF NOT EXISTS sync_logs (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  trigger_type TEXT NOT NULL,
  target_id TEXT REFERENCES targets(id) ON DELETE SET NULL,
  platform TEXT,
  status TEXT NOT NULL,
  http_status INTEGER,
  records_upserted INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  error_code TEXT,
  error_message TEXT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sync_logs_started_at ON sync_logs(started_at);
CREATE INDEX IF NOT EXISTS idx_sync_logs_run_id ON sync_logs(run_id);
CREATE INDEX IF NOT EXISTS idx_sync_logs_target_id ON sync_logs(target_id);

CREATE TABLE IF NOT EXISTS alert_rules (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  target_id TEXT REFERENCES targets(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  rule_type TEXT NOT NULL,
  threshold_value REAL NOT NULL,
  channel TEXT NOT NULL,
  destination TEXT NOT NULL,
  cooldown_hours INTEGER NOT NULL DEFAULT 24,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_triggered_at INTEGER,
  last_triggered_value REAL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS idx_alert_rules_enabled ON alert_rules(enabled);

CREATE TABLE IF NOT EXISTS catalog_cache_meta (
  source_key TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  etag TEXT,
  last_modified TEXT,
  item_count INTEGER,
  last_checked_at INTEGER,
  last_changed_at INTEGER
);

CREATE TABLE IF NOT EXISTS alert_deliveries (
  id TEXT PRIMARY KEY,
  rule_id TEXT NOT NULL REFERENCES alert_rules(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  payload_summary TEXT NOT NULL,
  response_code INTEGER,
  error_message TEXT,
  sent_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS idx_alert_deliveries_rule_sent ON alert_deliveries(rule_id, sent_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);

CREATE TABLE IF NOT EXISTS star_snapshots (
  id TEXT PRIMARY KEY,
  repo_slug TEXT NOT NULL,
  metric_date TEXT NOT NULL,
  stars INTEGER NOT NULL DEFAULT 0,
  forks INTEGER,
  open_issues INTEGER,
  watchers INTEGER,
  source TEXT NOT NULL DEFAULT 'github_api',
  is_sampled INTEGER NOT NULL DEFAULT 0,
  captured_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_star_snapshots_repo_date ON star_snapshots(repo_slug, metric_date);
CREATE INDEX IF NOT EXISTS idx_star_snapshots_repo ON star_snapshots(repo_slug);

CREATE TABLE IF NOT EXISTS growth_annotations (
  id TEXT PRIMARY KEY,
  project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
  event_date TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'launch',
  title TEXT NOT NULL,
  url TEXT,
  notes TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS idx_growth_annotations_date ON growth_annotations(event_date);
CREATE INDEX IF NOT EXISTS idx_growth_annotations_project ON growth_annotations(project_id);

CREATE TABLE IF NOT EXISTS live_events (
  id TEXT PRIMARY KEY,
  run_id TEXT,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'positive',
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  target_id TEXT REFERENCES targets(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  total_cumulative INTEGER NOT NULL DEFAULT 0,
  today_downloads INTEGER NOT NULL DEFAULT 0,
  delta_downloads INTEGER NOT NULL DEFAULT 0,
  delta_stars INTEGER NOT NULL DEFAULT 0,
  details_json TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE INDEX IF NOT EXISTS idx_live_events_created_at ON live_events(created_at);
CREATE INDEX IF NOT EXISTS idx_live_events_unread ON live_events(is_read);

CREATE TABLE IF NOT EXISTS github_traffic_daily (
  id TEXT PRIMARY KEY,
  repo_slug TEXT NOT NULL,
  metric_date TEXT NOT NULL,
  views_count INTEGER NOT NULL DEFAULT 0,
  views_uniques INTEGER NOT NULL DEFAULT 0,
  clones_count INTEGER NOT NULL DEFAULT 0,
  clones_uniques INTEGER NOT NULL DEFAULT 0,
  captured_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gh_traffic_daily_repo_date ON github_traffic_daily(repo_slug, metric_date);
CREATE INDEX IF NOT EXISTS idx_gh_traffic_daily_repo ON github_traffic_daily(repo_slug);

CREATE TABLE IF NOT EXISTS github_traffic_referrers (
  id TEXT PRIMARY KEY,
  repo_slug TEXT NOT NULL,
  referrer TEXT NOT NULL,
  views_count INTEGER NOT NULL DEFAULT 0,
  views_uniques INTEGER NOT NULL DEFAULT 0,
  snapshot_date TEXT NOT NULL,
  captured_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_gh_traffic_ref_repo_source ON github_traffic_referrers(repo_slug, referrer);
CREATE INDEX IF NOT EXISTS idx_gh_traffic_ref_repo ON github_traffic_referrers(repo_slug);
`;

export async function ensureSchema(): Promise<void> {
  if (!globalForDb.__schemaReadyPromise) {
    globalForDb.__schemaReadyPromise = (async () => {
      const client = getClient();
      await client.executeMultiple(SCHEMA_SQL);
    })();
  }
  return globalForDb.__schemaReadyPromise;
}
