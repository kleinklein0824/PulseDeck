import { describe, expect, it } from 'vitest';
import { computeSnapshotMetrics, splitDateRange } from '@/collectors/delta-engine';

describe('computeSnapshotMetrics', () => {
  it('marks first-ever snapshot as baseline with 0 daily downloads', () => {
    const rows = computeSnapshotMetrics(null, '2026-12-08', 15000, 3000);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      metricDate: '2026-12-08',
      dailyDownloads: 0,
      cumulativeDownloads: 15000,
      secondaryDaily: 0,
      secondaryCumulative: 3000,
      isBaseline: true,
      isInterpolated: false,
      anomalyFlag: null,
    });
  });

  it('computes normal 1-day delta cleanly', () => {
    const rows = computeSnapshotMetrics(
      { metricDate: '2026-12-07', cumulativeDownloads: 15000, secondaryCumulative: 3000 },
      '2026-12-08',
      15420,
      3110
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      metricDate: '2026-12-08',
      dailyDownloads: 420,
      cumulativeDownloads: 15420,
      secondaryDaily: 110,
      secondaryCumulative: 3110,
      isBaseline: false,
      isInterpolated: false,
      rawDelta: 420,
      anomalyFlag: null,
    });
  });

  it('interpolates missed days evenly with remainder on final day', () => {
    const rows = computeSnapshotMetrics(
      { metricDate: '2026-12-05', cumulativeDownloads: 1000, secondaryCumulative: 100 },
      '2026-12-08',
      1010,
      107
    );
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.metricDate)).toEqual(['2026-12-06', '2026-12-07', '2026-12-08']);
    expect(rows.map((r) => r.dailyDownloads)).toEqual([3, 3, 4]);
    expect(rows.map((r) => r.cumulativeDownloads)).toEqual([1003, 1006, 1010]);
    expect(rows.every((r) => r.isInterpolated)).toBe(true);
  });

  it('clamps negative delta to 0 while preserving rawDelta and NEGATIVE_DELTA flag', () => {
    const rows = computeSnapshotMetrics(
      { metricDate: '2026-12-07', cumulativeDownloads: 2000, secondaryCumulative: 500 },
      '2026-12-08',
      1850,
      510
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      dailyDownloads: 0,
      cumulativeDownloads: 1850,
      secondaryDaily: 10,
      rawDelta: -150,
      anomalyFlag: 'NEGATIVE_DELTA',
    });
  });

  it('handles same-day idempotent call safely', () => {
    const rows = computeSnapshotMetrics(
      { metricDate: '2026-12-08', cumulativeDownloads: 2000, secondaryCumulative: 0 },
      '2026-12-08',
      2000,
      0
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].dailyDownloads).toBe(0);
    expect(rows[0].anomalyFlag).toBeNull();
  });
});

describe('splitDateRange', () => {
  it('splits multi-year range into <= 365 day inclusive chunks', () => {
    const segments = splitDateRange('2025-01-01', '2026-12-08', 365);
    expect(segments.length).toBe(2);
    expect(segments[0]).toEqual({ start: '2025-01-01', end: '2025-12-31' });
    expect(segments[1]).toEqual({ start: '2026-01-01', end: '2026-12-08' });
  });

  it('returns empty array when start > end', () => {
    expect(splitDateRange('2026-12-10', '2026-12-01', 365)).toEqual([]);
  });
});
