import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { dailyMetrics, growthAnnotations, releaseEvents, targets } from '@/db/schema';
import { addUtcDays, utcDaysAgo } from '@/collectors/delta-engine';
import { computePctChange, getOverviewData } from './analytics';

export type AnnotationCategory = 'launch' | 'article' | 'social' | 'featured' | 'incident';

export interface WeekdayBucket {
  dayIndex: number; // 0=Mon .. 6=Sun
  label: string;
  avgDownloads: number;
  totalDownloads: number;
  sampleCount: number;
  isWeekend: boolean;
}

export interface WeekdayRhythmResult {
  days: WeekdayBucket[];
  bestDay: WeekdayBucket | null;
  weekdayAvg: number;
  weekendAvg: number;
  weekdayVsWeekendPct: number | null;
  profile: 'workday_dev' | 'weekend_hobby' | 'balanced';
  recommendation: string;
}

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function computeWeekdayRhythm(
  entries: Array<{ date: string; downloads: number }>
): WeekdayRhythmResult {
  const sums = Array(7).fill(0);
  const counts = Array(7).fill(0);

  for (const e of entries) {
    if (e.downloads < 0) continue;
    const d = new Date(`${e.date}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) continue;
    const jsDay = d.getUTCDay(); // 0=Sun..6=Sat
    const monIdx = jsDay === 0 ? 6 : jsDay - 1;
    sums[monIdx] += e.downloads;
    counts[monIdx] += 1;
  }

  const days: WeekdayBucket[] = WEEKDAY_LABELS.map((label, idx) => ({
    dayIndex: idx,
    label,
    avgDownloads: counts[idx] > 0 ? Math.round(sums[idx] / counts[idx]) : 0,
    totalDownloads: sums[idx],
    sampleCount: counts[idx],
    isWeekend: idx >= 5,
  }));

  const validDays = days.filter((d) => d.sampleCount > 0);
  const bestDay =
    validDays.length > 0
      ? [...validDays].sort((a, b) => b.avgDownloads - a.avgDownloads)[0]
      : null;

  const weekdayBuckets = days.slice(0, 5).filter((d) => d.sampleCount > 0);
  const weekendBuckets = days.slice(5).filter((d) => d.sampleCount > 0);

  const weekdayAvg =
    weekdayBuckets.length > 0
      ? Math.round(
          weekdayBuckets.reduce((s, d) => s + d.avgDownloads, 0) / weekdayBuckets.length
        )
      : 0;
  const weekendAvg =
    weekendBuckets.length > 0
      ? Math.round(
          weekendBuckets.reduce((s, d) => s + d.avgDownloads, 0) / weekendBuckets.length
        )
      : 0;

  const weekdayVsWeekendPct = computePctChange(weekdayAvg, weekendAvg);

  let profile: WeekdayRhythmResult['profile'] = 'balanced';
  let recommendation =
    '当前下载量在工作日与周末分布较为均衡，可结合版本功能节奏灵活发版。';

  if (weekdayAvg > weekendAvg * 1.15 && bestDay) {
    profile = 'workday_dev';
    recommendation = `典型工作日开发者型流量（工作日均值比周末高 ${weekdayVsWeekendPct ?? 0}%），建议优先在 ${bestDay.label} 发布大版本或推广推文以最大化首波转化。`;
  } else if (weekendAvg > weekdayAvg * 1.15 && bestDay) {
    profile = 'weekend_hobby';
    recommendation = `周末极客/业余项目流量活跃，建议在周五晚或 ${bestDay.label} 上线重要更新与社区帖。`;
  } else if (bestDay) {
    recommendation = `历史峰值通常出现在 ${bestDay.label}（日均 ${bestDay.avgDownloads.toLocaleString('en-US')}），可作为常规发版窗口参考。`;
  }

  return {
    days,
    bestDay,
    weekdayAvg,
    weekendAvg,
    weekdayVsWeekendPct,
    profile,
    recommendation,
  };
}

export interface AnnotationImpact {
  id: string;
  projectId: string | null;
  eventDate: string;
  category: string;
  title: string;
  url: string | null;
  notes: string | null;
  before7dAvg: number;
  after7dAvg: number;
  liftPct: number | null;
  netIncremental7d: number;
}

export function computeAnnotationImpacts(
  dailyTotalsByDate: Map<string, number>,
  annotations: Array<{
    id: string;
    projectId: string | null;
    eventDate: string;
    category: string;
    title: string;
    url: string | null;
    notes: string | null;
  }>
): AnnotationImpact[] {
  return annotations.map((ann) => {
    let beforeSum = 0;
    let beforeDays = 0;
    for (let i = 1; i <= 7; i++) {
      const d = addUtcDays(ann.eventDate, -i);
      if (dailyTotalsByDate.has(d)) {
        beforeSum += dailyTotalsByDate.get(d)!;
        beforeDays++;
      }
    }

    let afterSum = 0;
    let afterDays = 0;
    for (let i = 0; i < 7; i++) {
      const d = addUtcDays(ann.eventDate, i);
      if (dailyTotalsByDate.has(d)) {
        afterSum += dailyTotalsByDate.get(d)!;
        afterDays++;
      }
    }

    const before7dAvg = beforeDays > 0 ? Math.round(beforeSum / beforeDays) : 0;
    const after7dAvg = afterDays > 0 ? Math.round(afterSum / afterDays) : 0;
    const liftPct = computePctChange(after7dAvg, before7dAvg);
    const netIncremental7d = Math.round((after7dAvg - before7dAvg) * afterDays);

    return {
      ...ann,
      before7dAvg,
      after7dAvg,
      liftPct,
      netIncremental7d,
    };
  });
}

export interface HealthRadarResult {
  axes: Array<{ key: string; label: string; score: number }>;
  overallScore: number;
  grade: 'S' | 'A' | 'B' | 'C';
  tips: string[];
}

export function computeProjectHealthRadar(input: {
  totalCumulative: number;
  last7dGrowthPct: number | null;
  periodGrowthPct: number | null;
  totalStars: number;
  avgRating: number | null;
  releasesLast90d: number;
  platformCount: number;
  errorTargetCount: number;
}): HealthRadarResult {
  const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

  // Scale: log10 scale (10 -> 16, 1k -> 50, 100k -> 83, 1M+ -> 100)
  const scale = input.totalCumulative > 0
    ? clamp((Math.log10(input.totalCumulative + 1) / 6.2) * 100)
    : 0;

  // Momentum: 7d & period growth
  const g7 = input.last7dGrowthPct ?? 0;
  const gp = input.periodGrowthPct ?? 0;
  const momentum = clamp(62 + g7 * 0.7 + gp * 0.4);

  // Reputation: Stars + ratings
  const starScore = input.totalStars > 0 ? (Math.log10(input.totalStars + 1) / 4.3) * 85 : 0;
  const ratingBonus = input.avgRating !== null ? (input.avgRating / 5) * 20 : 10;
  const reputation = clamp(starScore + ratingBonus);

  // Velocity: releases in last 90 days (0 -> 25, 3 -> 65, 10+ -> 98)
  const velocity = clamp(25 + Math.min(75, input.releasesLast90d * 9));

  // Reach: channel count across ecosystems (1 -> 35, 3 -> 75, 5+ -> 100)
  const reach = clamp(Math.min(100, input.platformCount * 22 + 12));

  // Integrity: healthy targets
  const integrity = clamp(100 - input.errorTargetCount * 20);

  const axes = [
    { key: 'scale', label: '体量规模', score: scale },
    { key: 'momentum', label: '增长动能', score: momentum },
    { key: 'reputation', label: '社区声誉', score: reputation },
    { key: 'velocity', label: '迭代频率', score: velocity },
    { key: 'reach', label: '渠道覆盖', score: reach },
    { key: 'integrity', label: '采集健康', score: integrity },
  ];

  const overallScore = clamp(axes.reduce((s, a) => s + a.score, 0) / axes.length);
  const grade: HealthRadarResult['grade'] =
    overallScore >= 85 ? 'S' : overallScore >= 70 ? 'A' : overallScore >= 50 ? 'B' : 'C';

  const tips: string[] = [];
  if (reach < 65) {
    tips.push('渠道覆盖偏少：建议同步发布 npmmirror、GitHub Releases 或 Open VSX 以扩大分发触达。');
  }
  if (velocity < 55) {
    tips.push('近 90 天发版频率较低：保持规律版本迭代通常能有效激活用户更新与新安装。');
  }
  if (momentum < 55) {
    tips.push('近期增长动能放缓：可在「增长实验室」记录推广文章或发版事件，观察 7 日净增量转化。');
  }
  if (reputation < 60) {
    tips.push('社区 Stars/评分仍有提升空间：可在 README 顶部嵌入高清数据战报卡片与 Star 引导。');
  }
  if (integrity < 90) {
    tips.push('存在同步异常目标：请前往「采集日志」或「设置体检」排查限流并配置 GitHub Token。');
  }
  if (tips.length === 0) {
    tips.push('各项维度表现优异，建议每周导出一次复盘简报沉淀发版与推广规律。');
  }

  return { axes, overallScore, grade, tips: tips.slice(0, 3) };
}

export async function getInsightsData(projectId?: string, days = 365) {
  await ensureSchema();
  const safeDays = Math.min(365, Math.max(30, days));
  const endDate = utcDaysAgo(1);
  const startDate = addUtcDays(endDate, -(safeDays - 1));

  const overview = await getOverviewData({
    projectId,
    from: utcDaysAgo(29),
    to: endDate,
  });

  const targetRows = projectId
    ? await db.select().from(targets).where(eq(targets.projectId, projectId))
    : await db.select().from(targets);

  const countedIds = targetRows.filter((t) => t.countsTowardTotal).map((t) => t.id);
  const allIds = targetRows.map((t) => t.id);

  const metrics =
    countedIds.length > 0
      ? await db
          .select()
          .from(dailyMetrics)
          .where(
            and(
              inArray(dailyMetrics.targetId, countedIds),
              gte(dailyMetrics.metricDate, startDate),
              lte(dailyMetrics.metricDate, endDate)
            )
          )
          .orderBy(asc(dailyMetrics.metricDate))
      : [];

  const dailyTotalsByDate = new Map<string, number>();
  for (const m of metrics) {
    dailyTotalsByDate.set(
      m.metricDate,
      (dailyTotalsByDate.get(m.metricDate) ?? 0) + m.dailyDownloads
    );
  }

  const heatmapData: Array<[string, number]> = [];
  let maxVal = 0;
  for (let i = 0; i < safeDays; i++) {
    const d = addUtcDays(startDate, i);
    const val = dailyTotalsByDate.get(d) ?? 0;
    if (val > maxVal) maxVal = val;
    heatmapData.push([d, val]);
  }

  const weekdayRhythm = computeWeekdayRhythm(
    Array.from(dailyTotalsByDate.entries()).map(([date, downloads]) => ({ date, downloads }))
  );

  const since90 = utcDaysAgo(90);
  const relRows =
    allIds.length > 0
      ? await db
          .select()
          .from(releaseEvents)
          .where(
            and(
              inArray(releaseEvents.targetId, allIds),
              gte(releaseEvents.publishedDate, since90)
            )
          )
      : [];

  const distinctPlatforms = new Set(targetRows.map((t) => t.platform));
  const healthRadar = computeProjectHealthRadar({
    totalCumulative: overview.kpis.totalCumulative,
    last7dGrowthPct: overview.kpis.last7dGrowthPct,
    periodGrowthPct: overview.kpis.periodGrowthPct,
    totalStars: overview.kpis.totalStars,
    avgRating: overview.kpis.avgRating,
    releasesLast90d: new Set(relRows.map((r) => r.version)).size,
    platformCount: distinctPlatforms.size,
    errorTargetCount: overview.syncStatus.errorCount,
  });

  const annRows = projectId
    ? await db
        .select()
        .from(growthAnnotations)
        .where(
          or(eq(growthAnnotations.projectId, projectId), isNull(growthAnnotations.projectId))
        )
        .orderBy(desc(growthAnnotations.eventDate))
    : await db
        .select()
        .from(growthAnnotations)
        .orderBy(desc(growthAnnotations.eventDate));

  const annotationImpacts = computeAnnotationImpacts(dailyTotalsByDate, annRows);

  return {
    projects: overview.projects,
    calendarHeatmap: {
      startDate,
      endDate,
      maxVal,
      data: heatmapData,
    },
    weekdayRhythm,
    healthRadar,
    annotationImpacts,
  };
}
