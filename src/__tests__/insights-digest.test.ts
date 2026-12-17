import { describe, expect, it } from 'vitest';
import {
  computeAnnotationImpacts,
  computeProjectHealthRadar,
  computeWeekdayRhythm,
} from '@/lib/insights';
import { generateMarkdownDigest } from '@/lib/digest';

describe('computeWeekdayRhythm', () => {
  it('identifies workday developer profile and best release day', () => {
    // 2026-12-07 Mon, 08 Tue, 09 Wed, 10 Thu, 11 Fri, 12 Sat, 13 Sun
    const entries = [
      { date: '2026-12-07', downloads: 1000 },
      { date: '2026-12-08', downloads: 1500 },
      { date: '2026-12-09', downloads: 1100 },
      { date: '2026-12-10', downloads: 1050 },
      { date: '2026-12-11', downloads: 950 },
      { date: '2026-12-12', downloads: 400 },
      { date: '2026-12-13', downloads: 350 },
    ];
    const rhythm = computeWeekdayRhythm(entries);
    expect(rhythm.bestDay?.label).toBe('周二');
    expect(rhythm.profile).toBe('workday_dev');
    expect(rhythm.weekdayAvg).toBeGreaterThan(rhythm.weekendAvg);
    expect(rhythm.recommendation).toContain('周二');
  });
});

describe('computeAnnotationImpacts', () => {
  it('computes before/after 7d average, lift %, and net incremental downloads', () => {
    const daily = new Map<string, number>([
      ['2026-12-01', 100],
      ['2026-12-02', 100],
      ['2026-12-03', 100],
      ['2026-12-04', 250],
      ['2026-12-05', 250],
      ['2026-12-06', 250],
    ]);
    const impacts = computeAnnotationImpacts(daily, [
      {
        id: 'ann-1',
        projectId: null,
        eventDate: '2026-12-04',
        category: 'article',
        title: 'Featured in Weekly Newsletter',
        url: null,
        notes: null,
      },
    ]);
    expect(impacts[0].before7dAvg).toBe(100);
    expect(impacts[0].after7dAvg).toBe(250);
    expect(impacts[0].liftPct).toBe(150);
    expect(impacts[0].netIncremental7d).toBe(450);
  });
});

describe('computeProjectHealthRadar', () => {
  it('scores 6 axes between 0-100 and assigns valid grade', () => {
    const radar = computeProjectHealthRadar({
      totalCumulative: 2_500_000,
      last7dGrowthPct: 18,
      periodGrowthPct: 24,
      totalStars: 14_406,
      avgRating: 4.8,
      releasesLast90d: 8,
      platformCount: 4,
      errorTargetCount: 0,
    });
    expect(radar.axes).toHaveLength(6);
    expect(radar.axes.every((a) => a.score >= 0 && a.score <= 100)).toBe(true);
    expect(radar.grade).toBe('S');
  });
});

describe('generateMarkdownDigest', () => {
  it('formats structured Markdown executive review', () => {
    const rhythm = computeWeekdayRhythm([{ date: '2026-12-08', downloads: 1200 }]);
    const radar = computeProjectHealthRadar({
      totalCumulative: 50000,
      last7dGrowthPct: 10,
      periodGrowthPct: 15,
      totalStars: 500,
      avgRating: null,
      releasesLast90d: 2,
      platformCount: 3,
      errorTargetCount: 0,
    });

    const md = generateMarkdownDigest({
      projectName: 'dsh-market',
      periodLabel: '本周 (7 日)',
      generatedDate: '2026-12-09',
      kpis: {
        totalCumulative: 50000,
        periodDownloads: 8400,
        periodGrowthPct: 12.5,
        dailyAvg: 1200,
        totalStars: 500,
        starsGrowth7d: 25,
        downloadsPerStar: 100,
        bestMarketRank: 3,
        downloadMilestone: { current: 50000, target: 100000, progressPct: 50, etaDays: 42 },
      },
      channels: [{ label: 'npm', downloads: 5000, sharePct: 59.5, growth7dPct: 10 }],
      releaseImpacts: [],
      annotationImpacts: [],
      weekdayRhythm: rhythm,
      healthRadar: radar,
    });

    expect(md).toContain('# dsh-market — 本周 (7 日)增长复盘简报');
    expect(md).toContain('50,000');
    expect(md).toContain('dsh-market');
    expect(md.toUpperCase()).toContain('100K');
  });
});
