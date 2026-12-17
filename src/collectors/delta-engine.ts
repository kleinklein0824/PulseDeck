export interface PreviousSnapshot {
  metricDate: string; // UTC YYYY-MM-DD
  cumulativeDownloads: number;
  secondaryCumulative: number;
}

export interface ComputedMetricRow {
  metricDate: string;
  dailyDownloads: number;
  cumulativeDownloads: number;
  secondaryDaily: number;
  secondaryCumulative: number;
  isBaseline: boolean;
  isInterpolated: boolean;
  rawDelta: number | null;
  anomalyFlag: 'NEGATIVE_DELTA' | null;
}

export function utcToday(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function addUtcDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function utcDaysAgo(days: number, now: Date = new Date()): string {
  return addUtcDays(utcToday(now), -days);
}

export function diffUtcDays(fromDate: string, toDate: string): number {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/**
 * Splits an inclusive [startDate, endDate] range into chunks of at most `maxDays` days.
 */
export function splitDateRange(
  startDate: string,
  endDate: string,
  maxDays = 365
): Array<{ start: string; end: string }> {
  if (startDate > endDate) return [];
  const step = Math.max(1, maxDays);
  const ranges: Array<{ start: string; end: string }> = [];
  let cursor = startDate;

  while (cursor <= endDate) {
    const tentativeEnd = addUtcDays(cursor, step - 1);
    const chunkEnd = tentativeEnd < endDate ? tentativeEnd : endDate;
    ranges.push({ start: cursor, end: chunkEnd });
    cursor = addUtcDays(chunkEnd, 1);
  }
  return ranges;
}

/**
 * Computes daily increments from cumulative marketplace snapshots, handling:
 * 1. First-time baseline ingestion (dailyDownloads=0, isBaseline=true)
 * 2. Same-day idempotent recalculation (gapDays <= 0)
 * 3. Negative delta protection (clamps dailyDownloads to 0, keeps rawDelta, flags NEGATIVE_DELTA)
 * 4. Multi-day missed sync gaps (linear interpolation with remainder on the latest day)
 */
export function computeSnapshotMetrics(
  prev: PreviousSnapshot | null,
  todayDate: string,
  todayCumulative: number,
  todaySecondary = 0
): ComputedMetricRow[] {
  if (!prev) {
    return [
      {
        metricDate: todayDate,
        dailyDownloads: 0,
        cumulativeDownloads: todayCumulative,
        secondaryDaily: 0,
        secondaryCumulative: todaySecondary,
        isBaseline: true,
        isInterpolated: false,
        rawDelta: null,
        anomalyFlag: null,
      },
    ];
  }

  const gapDays = diffUtcDays(prev.metricDate, todayDate);

  if (gapDays <= 0) {
    return [
      {
        metricDate: todayDate,
        dailyDownloads: 0,
        cumulativeDownloads: todayCumulative,
        secondaryDaily: 0,
        secondaryCumulative: todaySecondary,
        isBaseline: false,
        isInterpolated: false,
        rawDelta: 0,
        anomalyFlag: null,
      },
    ];
  }

  const rawPrimaryDelta = todayCumulative - prev.cumulativeDownloads;
  const rawSecondaryDelta = todaySecondary - prev.secondaryCumulative;

  if (rawPrimaryDelta < 0) {
    return [
      {
        metricDate: todayDate,
        dailyDownloads: 0,
        cumulativeDownloads: todayCumulative,
        secondaryDaily: Math.max(0, rawSecondaryDelta),
        secondaryCumulative: todaySecondary,
        isBaseline: false,
        isInterpolated: false,
        rawDelta: rawPrimaryDelta,
        anomalyFlag: 'NEGATIVE_DELTA',
      },
    ];
  }

  if (gapDays === 1) {
    return [
      {
        metricDate: todayDate,
        dailyDownloads: rawPrimaryDelta,
        cumulativeDownloads: todayCumulative,
        secondaryDaily: Math.max(0, rawSecondaryDelta),
        secondaryCumulative: todaySecondary,
        isBaseline: false,
        isInterpolated: false,
        rawDelta: rawPrimaryDelta,
        anomalyFlag: null,
      },
    ];
  }

  const rows: ComputedMetricRow[] = [];
  const basePrimary = Math.floor(rawPrimaryDelta / gapDays);
  const remPrimary = rawPrimaryDelta % gapDays;
  const safeSecondary = Math.max(0, rawSecondaryDelta);
  const baseSecondary = Math.floor(safeSecondary / gapDays);
  const remSecondary = safeSecondary % gapDays;

  let runningCum = prev.cumulativeDownloads;
  let runningSec = prev.secondaryCumulative;

  for (let i = 1; i <= gapDays; i++) {
    const isLast = i === gapDays;
    const dPrimary = basePrimary + (isLast ? remPrimary : 0);
    const dSec = baseSecondary + (isLast ? remSecondary : 0);
    runningCum += dPrimary;
    runningSec += dSec;

    rows.push({
      metricDate: addUtcDays(prev.metricDate, i),
      dailyDownloads: dPrimary,
      cumulativeDownloads: runningCum,
      secondaryDaily: dSec,
      secondaryCumulative: runningSec,
      isBaseline: false,
      isInterpolated: true,
      rawDelta: isLast ? rawPrimaryDelta : dPrimary,
      anomalyFlag: null,
    });
  }

  return rows;
}
