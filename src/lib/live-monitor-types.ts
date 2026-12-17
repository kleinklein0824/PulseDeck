export type PopupChannel = 'both' | 'desktop_card' | 'in_app' | 'system_toast';

export interface LiveMonitorConfig {
  enabled: boolean;
  pollIntervalMinutes: number;
  startupAutoSync: boolean;
  startupPopup: boolean;
  notifyOnDownloadRise: boolean;
  minDownloadDelta: number;
  notifyOnStarRise: boolean;
  notifyOnMilestone: boolean;
  notifyOnNewVersion: boolean;
  popupChannel: PopupChannel;
  popupDurationSec: number;
  soundEnabled: boolean;
  quietHoursEnabled: boolean;
  quietHoursStart: number;
  quietHoursEnd: number;
}

export const DEFAULT_LIVE_MONITOR_CONFIG: LiveMonitorConfig = {
  enabled: true,
  pollIntervalMinutes: 5,
  startupAutoSync: true,
  startupPopup: true,
  notifyOnDownloadRise: true,
  minDownloadDelta: 1,
  notifyOnStarRise: true,
  notifyOnMilestone: true,
  notifyOnNewVersion: true,
  popupChannel: 'both',
  popupDurationSec: 10,
  soundEnabled: false,
  quietHoursEnabled: false,
  quietHoursStart: 23,
  quietHoursEnd: 8,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function normalizeBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  return fallback;
}

function normalizePopupChannel(value: unknown, fallback: PopupChannel): PopupChannel {
  if (
    value === 'both' ||
    value === 'desktop_card' ||
    value === 'in_app' ||
    value === 'system_toast'
  ) {
    return value;
  }
  return fallback;
}

export function normalizeLiveMonitorConfig(
  raw?: Partial<LiveMonitorConfig> | Record<string, unknown> | null
): LiveMonitorConfig {
  const src = (raw ?? {}) as Record<string, unknown>;
  return {
    enabled: normalizeBool(src.enabled, DEFAULT_LIVE_MONITOR_CONFIG.enabled),
    pollIntervalMinutes: clampInt(
      src.pollIntervalMinutes,
      DEFAULT_LIVE_MONITOR_CONFIG.pollIntervalMinutes,
      1,
      60
    ),
    startupAutoSync: normalizeBool(
      src.startupAutoSync,
      DEFAULT_LIVE_MONITOR_CONFIG.startupAutoSync
    ),
    startupPopup: normalizeBool(src.startupPopup, DEFAULT_LIVE_MONITOR_CONFIG.startupPopup),
    notifyOnDownloadRise: normalizeBool(
      src.notifyOnDownloadRise,
      DEFAULT_LIVE_MONITOR_CONFIG.notifyOnDownloadRise
    ),
    minDownloadDelta: clampInt(
      src.minDownloadDelta,
      DEFAULT_LIVE_MONITOR_CONFIG.minDownloadDelta,
      1,
      1_000_000
    ),
    notifyOnStarRise: normalizeBool(
      src.notifyOnStarRise,
      DEFAULT_LIVE_MONITOR_CONFIG.notifyOnStarRise
    ),
    notifyOnMilestone: normalizeBool(
      src.notifyOnMilestone,
      DEFAULT_LIVE_MONITOR_CONFIG.notifyOnMilestone
    ),
    notifyOnNewVersion: normalizeBool(
      src.notifyOnNewVersion,
      DEFAULT_LIVE_MONITOR_CONFIG.notifyOnNewVersion
    ),
    popupChannel: normalizePopupChannel(
      src.popupChannel,
      DEFAULT_LIVE_MONITOR_CONFIG.popupChannel
    ),
    popupDurationSec: clampInt(
      src.popupDurationSec,
      DEFAULT_LIVE_MONITOR_CONFIG.popupDurationSec,
      4,
      30
    ),
    soundEnabled: normalizeBool(src.soundEnabled, DEFAULT_LIVE_MONITOR_CONFIG.soundEnabled),
    quietHoursEnabled: normalizeBool(
      src.quietHoursEnabled,
      DEFAULT_LIVE_MONITOR_CONFIG.quietHoursEnabled
    ),
    quietHoursStart: clampInt(
      src.quietHoursStart,
      DEFAULT_LIVE_MONITOR_CONFIG.quietHoursStart,
      0,
      23
    ),
    quietHoursEnd: clampInt(
      src.quietHoursEnd,
      DEFAULT_LIVE_MONITOR_CONFIG.quietHoursEnd,
      0,
      23
    ),
  };
}

export type LiveEventType =
  | 'startup_summary'
  | 'download_rise'
  | 'star_rise'
  | 'milestone_hit'
  | 'new_version'
  | 'rank_up';

export type LiveEventSeverity = 'info' | 'positive' | 'celebration';

export interface TargetChangeItem {
  targetId: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  platform: string;
  platformLabel: string;
  platformColor: string;
  identifier: string;
  displayName: string;
  countsTowardTotal: boolean;
  prevCumulative: number;
  nextCumulative: number;
  deltaDownloads: number;
  prevStars: number | null;
  nextStars: number | null;
  deltaStars: number;
  prevVersion: string | null;
  nextVersion: string | null;
  versionChanged: boolean;
  prevRank: number | null;
  nextRank: number | null;
  rankDelta: number | null;
}

export interface MilestoneCrossedItem {
  metric: 'downloads' | 'stars';
  threshold: number;
  prevValue: number;
  nextValue: number;
}

export interface LivePopupHighlight {
  targetId: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  platform: string;
  platformLabel: string;
  platformColor: string;
  identifier: string;
  label: string;
  deltaDownloads: number;
  deltaStars: number;
  newVersion: string | null;
  rankDelta: number | null;
  newRank: number | null;
}

export interface LivePopupPayload {
  id: string;
  eventId?: string;
  kind: 'startup' | 'growth' | 'milestone' | 'version' | 'rank' | 'info';
  severity: LiveEventSeverity;
  badgeText: string;
  title: string;
  subtitle: string;
  totalCumulative: number;
  todayDownloads: number;
  latestCompletedDayDownloads: number;
  latestCompletedDayDate: string | null;
  deltaDownloads: number;
  totalStars: number;
  deltaStars: number;
  highlights: LivePopupHighlight[];
  targetRoute: string;
  durationSec: number;
  createdAtMs: number;
  isTest?: boolean;
}

export interface CurrentLiveSummary {
  totalCumulative: number;
  todayDownloads: number;
  latestCompletedDayDownloads: number;
  latestCompletedDayDate: string | null;
  totalStars: number;
  lastSyncedAt: number | null;
  targetCount: number;
}

export interface LiveSyncSnapshot extends CurrentLiveSummary {
  runId: string;
  succeeded: number;
  failed: number;
  totalTargets: number;
  deltaDownloads: number;
  deltaStars: number;
  changes: TargetChangeItem[];
  milestonesCrossed: MilestoneCrossedItem[];
  timestamp: number;
}

export interface LiveEventRecord {
  id: string;
  runId: string | null;
  eventType: LiveEventType | string;
  severity: LiveEventSeverity | string;
  projectId: string | null;
  targetId: string | null;
  title: string;
  message: string;
  totalCumulative: number;
  todayDownloads: number;
  deltaDownloads: number;
  deltaStars: number;
  details: {
    highlights?: LivePopupHighlight[];
    targetRoute?: string;
    latestCompletedDayDownloads?: number;
    latestCompletedDayDate?: string | null;
    totalStars?: number;
  } | null;
  isRead: boolean;
  createdAtMs: number;
}
