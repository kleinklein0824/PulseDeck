import { describe, expect, it } from 'vitest';
import { addUtcDays } from '@/collectors/delta-engine';
import {
  computeChannelIntelligence,
  detectDownloadAnomalies,
  simulateGrowthScenarios,
} from '@/lib/workbench-engine';

describe('workbench intelligence engine', () => {
  it('detects surges & drops and matches releases, annotations, and sync outages', () => {
    const start = '2026-10-01';
    const dailyTotals = Array.from({ length: 40 }, (_, i) => {
      const date = addUtcDays(start, i);
      let downloads = 100 + (i % 3) * 5;
      if (i === 18) downloads = 380; // release-driven surge
      if (i === 25) downloads = 450; // event-driven surge
      if (i === 32) downloads = 410; // unattributed surge
      if (i === 36) downloads = 10; // sync-outage drop
      return { date, downloads };
    });

    const syncErrors = new Map<string, number>([[addUtcDays(start, 36), 2]]);

    const res = detectDownloadAnomalies({
      dailyTotals,
      releases: [
        { version: '2.1.0', publishedDate: addUtcDays(start, 17), platform: 'npm' },
      ],
      annotations: [
        { id: 'ann-1', eventDate: addUtcDays(start, 25), title: '阮一峰周刊推荐', category: 'article' },
      ],
      syncErrorsByDate: syncErrors,
    });

    expect(res.surgeCount).toBe(3);
    expect(res.dropCount).toBe(1);
    expect(res.attributedCount).toBe(3);
    expect(res.attributedRatePct).toBe(75);

    const byDate = new Map(res.anomalies.map((a) => [a.date, a]));
    expect(byDate.get(addUtcDays(start, 18))?.attribution).toBe('release_driven');
    expect(byDate.get(addUtcDays(start, 25))?.attribution).toBe('event_driven');
    expect(byDate.get(addUtcDays(start, 32))?.attribution).toBe('unattributed');
    expect(byDate.get(addUtcDays(start, 36))?.attribution).toBe('sync_outage');
  });

  it('computes China mirror share, channel shifts, VS Code stickiness, and version adoption', () => {
    const endDate = '2026-11-30';
    const metrics: Array<{
      targetId: string;
      metricDate: string;
      dailyDownloads: number;
      extraJson: string | null;
    }> = [];

    for (let i = 29; i >= 0; i--) {
      const d = addUtcDays(endDate, -i);
      const isLast7 = i <= 6;
      metrics.push({
        targetId: 't-npm',
        metricDate: d,
        dailyDownloads: isLast7 ? 100 : 120,
        extraJson: null,
      });
      metrics.push({
        targetId: 't-mirror',
        metricDate: d,
        dailyDownloads: isLast7 ? 100 : 40,
        extraJson:
          i === 0
            ? JSON.stringify({ versions: { '1.2.0': 70, '1.1.0': 30 } })
            : null,
      });
    }

    const intel = computeChannelIntelligence({
      targets: [
        {
          id: 't-npm',
          platform: 'npm',
          identifier: 'pkg',
          countsTowardTotal: true,
          latestCumulative: 5000,
          latestSecondaryCumulative: 0,
          latestVersion: '1.2.0',
        },
        {
          id: 't-mirror',
          platform: 'npmmirror',
          identifier: 'pkg',
          countsTowardTotal: true,
          latestCumulative: 2500,
          latestSecondaryCumulative: 0,
          latestVersion: '1.2.0',
        },
        {
          id: 't-vsc',
          platform: 'vscode',
          identifier: 'pub.ext',
          countsTowardTotal: true,
          latestCumulative: 1000,
          latestSecondaryCumulative: 1800,
          latestVersion: '1.2.0',
        },
      ],
      metrics,
      totalStars: 250,
      totalCumulative: 8500,
      endDate,
    });

    expect(intel.hasMirrorComparison).toBe(true);
    expect(intel.mirrorShare7dPct).toBe(50);
    expect(intel.mirrorShareDeltaPct).toBeGreaterThan(0);
    expect(intel.efficiency.downloadsPerStar).toBe(34);
    expect(intel.efficiency.vscodeStickinessRatio).toBe(1.8);
    expect(intel.efficiency.topVersion).toBe('1.2.0');
    expect(intel.efficiency.topVersionSharePct).toBe(70);
    expect(intel.insights.length).toBeGreaterThan(0);
  });

  it('simulates What-If growth scenarios and reduces ETA under positive levers', () => {
    const sim = simulateGrowthScenarios(
      {
        currentCumulative: 10_000,
        dailyBaseline: 200,
        baselineSlope: 0,
        goalTarget: 25_000,
        horizonDays: 90,
        releasesPerMonth: 2,
        releaseLiftPct: 40,
        weeklyCompoundingPct: 5,
        promoSpikes: 2,
      },
      '2026-12-01'
    );

    expect(sim.dates).toHaveLength(90);
    expect(sim.simulatedFinal).toBeGreaterThan(sim.baselineFinal);
    expect(sim.baselineEtaDays).toBe(75);
    expect(sim.simulatedEtaDays).toBeLessThan(75);
    expect(sim.daysSaved).toBeGreaterThan(0);
    expect(sim.achievable).toBe(true);

    // Non-negative guard under negative compounding
    const downside = simulateGrowthScenarios(
      {
        currentCumulative: 10_000,
        dailyBaseline: 100,
        baselineSlope: -5,
        goalTarget: 15_000,
        horizonDays: 30,
        releasesPerMonth: 0,
        releaseLiftPct: 0,
        weeklyCompoundingPct: -15,
        promoSpikes: 0,
      },
      '2026-12-01'
    );
    expect(downside.simulatedCumulative.every((v) => v >= 10_000)).toBe(true);
  });
});
