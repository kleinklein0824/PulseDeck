import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LIVE_MONITOR_CONFIG,
  detectCrossedMilestones,
  evaluatePopupDirective,
  isWithinQuietHours,
  normalizeLiveMonitorConfig,
  type LiveSyncSnapshot,
  type TargetChangeItem,
} from '@/lib/live-monitor';

function makeSnapshot(overrides: Partial<LiveSyncSnapshot> = {}): LiveSyncSnapshot {
  return {
    runId: 'run-1',
    succeeded: 3,
    failed: 0,
    totalTargets: 3,
    totalCumulative: 12_500,
    todayDownloads: 140,
    latestCompletedDayDownloads: 320,
    latestCompletedDayDate: '2026-12-09',
    totalStars: 245,
    lastSyncedAt: Date.now(),
    targetCount: 3,
    deltaDownloads: 0,
    deltaStars: 0,
    changes: [],
    milestonesCrossed: [],
    timestamp: Date.now(),
    ...overrides,
  };
}

function makeChange(overrides: Partial<TargetChangeItem> = {}): TargetChangeItem {
  return {
    targetId: 't-1',
    projectId: 'p-1',
    projectSlug: 'my-plugin',
    projectName: 'My Plugin',
    platform: 'vscode',
    platformLabel: 'VS Code',
    platformColor: '#3B82F6',
    identifier: 'publisher.my-plugin',
    displayName: 'VS Code · My Plugin',
    countsTowardTotal: true,
    prevCumulative: 10_000,
    nextCumulative: 10_025,
    deltaDownloads: 25,
    prevStars: null,
    nextStars: null,
    deltaStars: 0,
    prevVersion: '1.0.0',
    nextVersion: '1.0.0',
    versionChanged: false,
    prevRank: null,
    nextRank: null,
    rankDelta: null,
    ...overrides,
  };
}

describe('normalizeLiveMonitorConfig', () => {
  it('applies defaults and clamps out-of-range numeric settings', () => {
    const cfg = normalizeLiveMonitorConfig({
      pollIntervalMinutes: 0,
      minDownloadDelta: -5,
      popupDurationSec: 999,
      quietHoursStart: 28,
      quietHoursEnd: -2,
      popupChannel: 'invalid' as never,
    });

    expect(cfg).toEqual({
      ...DEFAULT_LIVE_MONITOR_CONFIG,
      pollIntervalMinutes: 1,
      minDownloadDelta: 1,
      popupDurationSec: 30,
      quietHoursStart: 23,
      quietHoursEnd: 0,
      popupChannel: 'both',
    });
  });
});

describe('isWithinQuietHours', () => {
  it('handles disabled state and equal start/end boundaries', () => {
    expect(isWithinQuietHours(2, false, 23, 8)).toBe(false);
    expect(isWithinQuietHours(10, true, 10, 10)).toBe(false);
  });

  it('handles same-day quiet ranges', () => {
    expect(isWithinQuietHours(13, true, 12, 14)).toBe(true);
    expect(isWithinQuietHours(12, true, 12, 14)).toBe(true);
    expect(isWithinQuietHours(14, true, 12, 14)).toBe(false);
  });

  it('handles midnight-wrapping quiet ranges (23:00 -> 08:00)', () => {
    expect(isWithinQuietHours(23, true, 23, 8)).toBe(true);
    expect(isWithinQuietHours(3, true, 23, 8)).toBe(true);
    expect(isWithinQuietHours(7, true, 23, 8)).toBe(true);
    expect(isWithinQuietHours(8, true, 23, 8)).toBe(false);
    expect(isWithinQuietHours(15, true, 23, 8)).toBe(false);
  });
});

describe('detectCrossedMilestones', () => {
  it('returns empty on baseline (prevValue <= 0) or non-increasing values', () => {
    expect(detectCrossedMilestones(0, 15_000, 'downloads')).toEqual([]);
    expect(detectCrossedMilestones(10_000, 10_000, 'downloads')).toEqual([]);
    expect(detectCrossedMilestones(10_000, 9_500, 'downloads')).toEqual([]);
  });

  it('detects the highest crossed download and star milestone', () => {
    expect(detectCrossedMilestones(9_980, 26_000, 'downloads')).toEqual([
      { metric: 'downloads', threshold: 25_000, prevValue: 9_980, nextValue: 26_000 },
    ]);
    expect(detectCrossedMilestones(990, 1_005, 'stars')).toEqual([
      { metric: 'stars', threshold: 1_000, prevValue: 990, nextValue: 1_005 },
    ]);
  });

  it('supports order-of-magnitude steps above preset ladders', () => {
    expect(detectCrossedMilestones(1_950_000_000, 2_010_000_000, 'downloads')).toEqual([
      {
        metric: 'downloads',
        threshold: 2_000_000_000,
        prevValue: 1_950_000_000,
        nextValue: 2_010_000_000,
      },
    ]);
  });
});

describe('evaluatePopupDirective', () => {
  it('always emits startup summary popup when startupPopup is enabled', () => {
    const snapshot = makeSnapshot({ deltaDownloads: 0 });
    const directive = evaluatePopupDirective(snapshot, DEFAULT_LIVE_MONITOR_CONFIG, {
      reason: 'startup',
      nowHour: 2, // even during night, startup summary is never silenced
    });

    expect(directive.shouldNotify).toBe(true);
    expect(directive.eventType).toBe('startup_summary');
    expect(directive.popup?.kind).toBe('startup');
    expect(directive.popup?.totalCumulative).toBe(12_500);
    expect(directive.popup?.todayDownloads).toBe(140);
  });

  it('suppresses poll popup when no threshold is met', () => {
    const cfg = normalizeLiveMonitorConfig({ minDownloadDelta: 20 });
    const snapshot = makeSnapshot({
      deltaDownloads: 8,
      changes: [makeChange({ deltaDownloads: 8 })],
    });

    const directive = evaluatePopupDirective(snapshot, cfg, {
      reason: 'poll',
      nowHour: 14,
    });

    expect(directive.shouldNotify).toBe(false);
    expect(directive.popup).toBeNull();
    expect(directive.eventType).toBeNull();
  });

  it('triggers download_rise popup and routes to single changed project', () => {
    const cfg = normalizeLiveMonitorConfig({ minDownloadDelta: 10 });
    const snapshot = makeSnapshot({
      deltaDownloads: 25,
      changes: [makeChange({ deltaDownloads: 25, projectSlug: 'alpha-ext' })],
    });

    const directive = evaluatePopupDirective(snapshot, cfg, {
      reason: 'poll',
      nowHour: 14,
    });

    expect(directive.shouldNotify).toBe(true);
    expect(directive.eventType).toBe('download_rise');
    expect(directive.popup?.kind).toBe('growth');
    expect(directive.popup?.targetRoute).toBe('/projects/alpha-ext');
    expect(directive.popup?.highlights).toHaveLength(1);
  });

  it('prioritizes milestone celebration over regular download rise', () => {
    const snapshot = makeSnapshot({
      totalCumulative: 100_040,
      deltaDownloads: 55,
      changes: [makeChange({ deltaDownloads: 55 })],
      milestonesCrossed: [
        { metric: 'downloads', threshold: 100_000, prevValue: 99_985, nextValue: 100_040 },
      ],
    });

    const directive = evaluatePopupDirective(snapshot, DEFAULT_LIVE_MONITOR_CONFIG, {
      reason: 'poll',
      nowHour: 11,
    });

    expect(directive.shouldNotify).toBe(true);
    expect(directive.eventType).toBe('milestone_hit');
    expect(directive.severity).toBe('celebration');
    expect(directive.popup?.kind).toBe('milestone');
  });

  it('logs event during quiet hours while silencing popup unless manual/forced', () => {
    const cfg = normalizeLiveMonitorConfig({
      quietHoursEnabled: true,
      quietHoursStart: 23,
      quietHoursEnd: 8,
    });
    const snapshot = makeSnapshot({
      deltaDownloads: 30,
      changes: [makeChange({ deltaDownloads: 30 })],
    });

    const quietPoll = evaluatePopupDirective(snapshot, cfg, {
      reason: 'poll',
      nowHour: 2,
    });
    expect(quietPoll.shouldNotify).toBe(false);
    expect(quietPoll.eventType).toBe('download_rise');
    expect(quietPoll.popup).not.toBeNull();

    const manualDuringQuiet = evaluatePopupDirective(snapshot, cfg, {
      reason: 'manual',
      nowHour: 2,
    });
    expect(manualDuringQuiet.shouldNotify).toBe(true);
    expect(manualDuringQuiet.eventType).toBe('download_rise');
  });

  it('detects new version and rank improvement events', () => {
    const versionSnap = makeSnapshot({
      changes: [
        makeChange({
          deltaDownloads: 0,
          prevVersion: '1.2.0',
          nextVersion: '1.3.0',
          versionChanged: true,
        }),
      ],
    });
    const versionDir = evaluatePopupDirective(versionSnap, DEFAULT_LIVE_MONITOR_CONFIG, {
      reason: 'poll',
      nowHour: 15,
    });
    expect(versionDir.shouldNotify).toBe(true);
    expect(versionDir.eventType).toBe('new_version');
    expect(versionDir.popup?.kind).toBe('version');

    const rankSnap = makeSnapshot({
      changes: [
        makeChange({
          deltaDownloads: 0,
          platform: 'dsh_market',
          prevRank: 18,
          nextRank: 14,
          rankDelta: 4,
        }),
      ],
    });
    const rankDir = evaluatePopupDirective(rankSnap, DEFAULT_LIVE_MONITOR_CONFIG, {
      reason: 'poll',
      nowHour: 15,
    });
    expect(rankDir.shouldNotify).toBe(true);
    expect(rankDir.eventType).toBe('rank_up');
    expect(rankDir.popup?.kind).toBe('rank');
  });
});
