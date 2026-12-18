import {
  sqliteTable,
  text,
  integer,
  real,
  uniqueIndex,
  index,
} from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

/** 1. Project groupings: aggregates multiple distribution channels for one product */
export const projects = sqliteTable(
  'projects',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    iconUrl: text('icon_url'),
    repoUrl: text('repo_url'),
    homepageUrl: text('homepage_url'),
    isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(true),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [uniqueIndex('idx_projects_slug').on(t.slug)]
);

/** 2. Monitored targets: specific platform assets belonging to a project */
export const targets = sqliteTable(
  'targets',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    platform: text('platform').notNull(),
    identifier: text('identifier').notNull(),
    displayName: text('display_name').notNull(),
    /** Whether this target contributes to total project downloads (false for dsh_market to prevent double-counting) */
    countsTowardTotal: integer('counts_toward_total', { mode: 'boolean' })
      .notNull()
      .default(true),
    configJson: text('config_json'),
    latestVersion: text('latest_version'),
    latestCumulative: integer('latest_cumulative').notNull().default(0),
    latestSecondaryCumulative: integer('latest_secondary_cumulative').notNull().default(0),
    latestRatingAvg: real('latest_rating_avg'),
    latestRatingCount: integer('latest_rating_count'),
    latestStars: integer('latest_stars'),
    latestMarketRank: integer('latest_market_rank'),
    externalUrl: text('external_url'),
    iconUrl: text('icon_url'),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    backfillCompleted: integer('backfill_completed', { mode: 'boolean' })
      .notNull()
      .default(false),
    lastSyncedAt: integer('last_synced_at', { mode: 'timestamp_ms' }),
    lastSyncStatus: text('last_sync_status').notNull().default('pending'),
    lastSyncError: text('last_sync_error'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex('idx_targets_proj_plat_id').on(t.projectId, t.platform, t.identifier),
    index('idx_targets_project_id').on(t.projectId),
    index('idx_targets_enabled').on(t.enabled),
  ]
);

/** 3. Daily time-series snapshots */
export const dailyMetrics = sqliteTable(
  'daily_metrics',
  {
    id: text('id').primaryKey(),
    targetId: text('target_id')
      .notNull()
      .references(() => targets.id, { onDelete: 'cascade' }),
    metricDate: text('metric_date').notNull(),
    dailyDownloads: integer('daily_downloads').notNull().default(0),
    cumulativeDownloads: integer('cumulative_downloads'),
    secondaryDaily: integer('secondary_daily').notNull().default(0),
    secondaryCumulative: integer('secondary_cumulative'),
    ratingAvg: real('rating_avg'),
    ratingCount: integer('rating_count'),
    stars: integer('stars'),
    forks: integer('forks'),
    marketRank: integer('market_rank'),
    extraJson: text('extra_json'),
    isBaseline: integer('is_baseline', { mode: 'boolean' }).notNull().default(false),
    isInterpolated: integer('is_interpolated', { mode: 'boolean' }).notNull().default(false),
    rawDelta: integer('raw_delta'),
    anomalyFlag: text('anomaly_flag'),
    capturedAt: integer('captured_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex('idx_daily_metrics_target_date').on(t.targetId, t.metricDate),
    index('idx_daily_metrics_date').on(t.metricDate),
    index('idx_daily_metrics_target_date_desc').on(t.targetId, t.metricDate),
  ]
);

/** 4. Release events for chart annotations */
export const releaseEvents = sqliteTable(
  'release_events',
  {
    id: text('id').primaryKey(),
    targetId: text('target_id')
      .notNull()
      .references(() => targets.id, { onDelete: 'cascade' }),
    version: text('version').notNull(),
    tagName: text('tag_name'),
    publishedDate: text('published_date').notNull(),
    publishedAt: integer('published_at', { mode: 'timestamp_ms' }).notNull(),
    releaseUrl: text('release_url'),
    isPrerelease: integer('is_prerelease', { mode: 'boolean' }).notNull().default(false),
    notesSummary: text('notes_summary'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex('idx_release_target_version').on(t.targetId, t.version),
    index('idx_release_published_date').on(t.publishedDate),
  ]
);

/** 5. Sync audit logs */
export const syncLogs = sqliteTable(
  'sync_logs',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull(),
    triggerType: text('trigger_type').notNull(),
    targetId: text('target_id').references(() => targets.id, { onDelete: 'set null' }),
    platform: text('platform'),
    status: text('status').notNull(),
    httpStatus: integer('http_status'),
    recordsUpserted: integer('records_upserted').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }).notNull(),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    index('idx_sync_logs_started_at').on(t.startedAt),
    index('idx_sync_logs_run_id').on(t.runId),
    index('idx_sync_logs_target_id').on(t.targetId),
  ]
);

/** 6. Alert & milestone rules */
export const alertRules = sqliteTable(
  'alert_rules',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    targetId: text('target_id').references(() => targets.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    ruleType: text('rule_type').notNull(),
    thresholdValue: real('threshold_value').notNull(),
    channel: text('channel').notNull(),
    destination: text('destination').notNull(),
    cooldownHours: integer('cooldown_hours').notNull().default(24),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    lastTriggeredAt: integer('last_triggered_at', { mode: 'timestamp_ms' }),
    lastTriggeredValue: real('last_triggered_value'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [index('idx_alert_rules_enabled').on(t.enabled)]
);

/** 7. Catalog ETag cache metadata for large external feeds */
export const catalogCacheMeta = sqliteTable('catalog_cache_meta', {
  sourceKey: text('source_key').primaryKey(),
  url: text('url').notNull(),
  etag: text('etag'),
  lastModified: text('last_modified'),
  itemCount: integer('item_count'),
  lastCheckedAt: integer('last_checked_at', { mode: 'timestamp_ms' }),
  lastChangedAt: integer('last_changed_at', { mode: 'timestamp_ms' }),
});

/** 8. Alert delivery audit records */
export const alertDeliveries = sqliteTable(
  'alert_deliveries',
  {
    id: text('id').primaryKey(),
    ruleId: text('rule_id')
      .notNull()
      .references(() => alertRules.id, { onDelete: 'cascade' }),
    status: text('status').notNull(),
    payloadSummary: text('payload_summary').notNull(),
    responseCode: integer('response_code'),
    errorMessage: text('error_message'),
    sentAt: integer('sent_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [index('idx_alert_deliveries_rule_sent').on(t.ruleId, t.sentAt)]
);

/** 9. Runtime application settings (UI-configured GitHub Token, auto-sync interval, etc.) */
export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

/** 10. Authoritative GitHub repository star & community snapshots */
export const starSnapshots = sqliteTable(
  'star_snapshots',
  {
    id: text('id').primaryKey(),
    repoSlug: text('repo_slug').notNull(), // normalized lowercase "owner/repo"
    metricDate: text('metric_date').notNull(), // UTC YYYY-MM-DD
    stars: integer('stars').notNull().default(0),
    forks: integer('forks'),
    openIssues: integer('open_issues'),
    watchers: integer('watchers'),
    source: text('source').notNull().default('github_api'), // 'github_api' | 'github_stargazers_api' | 'dsh_catalog'
    isSampled: integer('is_sampled', { mode: 'boolean' }).notNull().default(false),
    capturedAt: integer('captured_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex('idx_star_snapshots_repo_date').on(t.repoSlug, t.metricDate),
    index('idx_star_snapshots_repo').on(t.repoSlug),
  ]
);

/** 11. Custom growth event annotations (launches, blog posts, featured picks, incidents) */
export const growthAnnotations = sqliteTable(
  'growth_annotations',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    eventDate: text('event_date').notNull(), // UTC YYYY-MM-DD
    category: text('category').notNull().default('launch'), // 'launch' | 'article' | 'social' | 'featured' | 'incident'
    title: text('title').notNull(),
    url: text('url'),
    notes: text('notes'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index('idx_growth_annotations_date').on(t.eventDate),
    index('idx_growth_annotations_project').on(t.projectId),
  ]
);

/** 12. Real-time monitoring change events & startup/poll summaries */
export const liveEvents = sqliteTable(
  'live_events',
  {
    id: text('id').primaryKey(),
    runId: text('run_id'),
    eventType: text('event_type').notNull(), // 'startup_summary' | 'download_rise' | 'star_rise' | 'milestone_hit' | 'new_version' | 'rank_up'
    severity: text('severity').notNull().default('positive'), // 'info' | 'positive' | 'celebration'
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    targetId: text('target_id').references(() => targets.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    message: text('message').notNull(),
    totalCumulative: integer('total_cumulative').notNull().default(0),
    todayDownloads: integer('today_downloads').notNull().default(0),
    deltaDownloads: integer('delta_downloads').notNull().default(0),
    deltaStars: integer('delta_stars').notNull().default(0),
    detailsJson: text('details_json'),
    isRead: integer('is_read', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    index('idx_live_events_created_at').on(t.createdAt),
    index('idx_live_events_unread').on(t.isRead),
  ]
);

/** 13. Permanent daily archive of GitHub Traffic unique visitors & clones (exceeding 14d API retention) */
export const githubTrafficDaily = sqliteTable(
  'github_traffic_daily',
  {
    id: text('id').primaryKey(),
    repoSlug: text('repo_slug').notNull(),
    metricDate: text('metric_date').notNull(),
    viewsCount: integer('views_count').notNull().default(0),
    viewsUniques: integer('views_uniques').notNull().default(0),
    clonesCount: integer('clones_count').notNull().default(0),
    clonesUniques: integer('clones_uniques').notNull().default(0),
    capturedAt: integer('captured_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex('idx_gh_traffic_daily_repo_date').on(t.repoSlug, t.metricDate),
    index('idx_gh_traffic_daily_repo').on(t.repoSlug),
  ]
);

/** 14. Latest GitHub Traffic top referrers snapshot per repository */
export const githubTrafficReferrers = sqliteTable(
  'github_traffic_referrers',
  {
    id: text('id').primaryKey(),
    repoSlug: text('repo_slug').notNull(),
    referrer: text('referrer').notNull(),
    viewsCount: integer('views_count').notNull().default(0),
    viewsUniques: integer('views_uniques').notNull().default(0),
    snapshotDate: text('snapshot_date').notNull(),
    capturedAt: integer('captured_at', { mode: 'timestamp_ms' })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    uniqueIndex('idx_gh_traffic_ref_repo_source').on(t.repoSlug, t.referrer),
    index('idx_gh_traffic_ref_repo').on(t.repoSlug),
  ]
);
