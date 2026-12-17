import { describe, expect, it } from 'vitest';
import {
  aggregateVersionBreakdown,
  computePctChange,
  computeReleaseImpacts,
  computeSMA,
  getBucketKey,
} from '@/lib/analytics';

describe('analytics helpers', () => {
  it('computes percentage change and handles zero denominator safely', () => {
    expect(computePctChange(150, 100)).toBe(50);
    expect(computePctChange(80, 100)).toBe(-20);
    expect(computePctChange(100, 0)).toBeNull();
    expect(computePctChange(0, 0)).toBe(0);
  });

  it('computes 7-day moving average', () => {
    expect(computeSMA([10, 20, 30, 40, 50, 60, 70, 80], 7)).toEqual([
      10, 15, 20, 25, 30, 35, 40, 50,
    ]);
  });

  it('buckets dates cleanly for day/week/month', () => {
    expect(getBucketKey('2026-12-09', 'day')).toBe('2026-12-09');
    expect(getBucketKey('2026-12-09', 'month')).toBe('2026-12');
    // 2026-12-09 is Wednesday -> Monday of that ISO week is 2026-12-07
    expect(getBucketKey('2026-12-09', 'week')).toBe('2026-12-07');
  });

  it('computes release before/after 7-day average impact', () => {
    const daily = new Map<string, number>([
      ['2026-12-01', 100],
      ['2026-12-02', 100],
      ['2026-12-03', 100],
      ['2026-12-04', 200],
      ['2026-12-05', 200],
      ['2026-12-06', 200],
    ]);
    const impacts = computeReleaseImpacts(daily, [
      {
        version: '1.2.0',
        tagName: 'v1.2.0',
        publishedDate: '2026-12-04',
        platform: 'github_release',
        releaseUrl: null,
      },
    ]);
    expect(impacts[0]).toMatchObject({
      before7dAvg: 100,
      after7dAvg: 200,
      liftPct: 100,
    });
  });

  it('aggregates npmmirror version breakdown into top series', () => {
    const res = aggregateVersionBreakdown([
      {
        metricDate: '2026-12-07',
        extraJson: JSON.stringify({ versions: { '1.86.1': 17000, '1.85.0': 200 } }),
      },
      {
        metricDate: '2026-12-08',
        extraJson: JSON.stringify({ versions: { '1.86.1': 15763, '1.87.0': 145 } }),
      },
    ]);
    expect(res.dates).toEqual(['2026-12-07', '2026-12-08']);
    expect(res.versions[0]).toBe('1.86.1');
    expect(res.series[0].values).toEqual([17000, 15763]);
  });
});
