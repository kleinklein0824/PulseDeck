import { addUtcDays, diffUtcDays } from '@/collectors/delta-engine';
import { PLATFORM_COLORS, PLATFORM_LABELS, type PlatformType } from '@/collectors/types';

export type AnomalyKind = 'surge' | 'drop';
export type AnomalyAttribution =
  | 'release_driven'
  | 'event_driven'
  | 'sync_outage'
  | 'unattributed';

export interface DownloadAnomaly {
  id: string;
  date: string;
  kind: AnomalyKind;
  downloads: number;
  baselineAvg: number;
  multiplier: number;
  zScore: number;
  attribution: AnomalyAttribution;
  attributionTitle: string;
  attributionDetail: string;
}

export interface AnomalyDetectionResult {
  anomalies: DownloadAnomaly[];
  totalAnomalies: number;
  surgeCount: number;
  dropCount: number;
  attributedCount: number;
  attributedRatePct: number;
  volatilityIndex: number;
}

export interface MirrorSharePoint {
  date: string;
  npm: number;
  npmmirror: number;
  mirrorSharePct: number;
}

export interface ChannelShiftItem {
  platform: PlatformType;
  label: string;
  color: string;
  share7dPct: number;
  sharePrev23dPct: number;
  shiftPct: number;
  downloads7d: number;
}

export interface ChannelIntelligenceResult {
  hasMirrorComparison: boolean;
  mirrorShare30dPct: number | null;
  mirrorShare7dPct: number | null;
  mirrorShareDeltaPct: number | null;
  mirrorShareTrend: MirrorSharePoint[];
  channelShifts: ChannelShiftItem[];
  efficiency: {
    downloadsPerStar: number | null;
    vscodeInstalls: number;
    vscodeUpdates: number;
    vscodeStickinessRatio: number | null;
    topVersion: string | null;
    topVersionSharePct: number | null;
    activeVersionCount: number;
    topVersions: Array<{ version: string; downloads: number; sharePct: number }>;
  };
  insights: string[];
}

export interface GrowthSimulationParams {
  currentCumulative: number;
  dailyBaseline: number;
  baselineSlope: number;
  goalTarget: number;
  horizonDays: number;
  releasesPerMonth: number;
  releaseLiftPct: number;
  weeklyCompoundingPct: number;
  promoSpikes: number;
}

export interface GrowthSimulationResult {
  dates: string[];
  baselineCumulative: number[];
  simulatedCumulative: number[];
  requiredCumulative: number[];
  baselineFinal: number;
  simulatedFinal: number;
  baselineEtaDays: number | null;
  simulatedEtaDays: number | null;
  daysSaved: number | null;
  requiredDailyAvg: number;
  simulatedDailyAvg: number;
  gapDaily: number;
  achievable: boolean;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export function detectDownloadAnomalies(input: {
  dailyTotals: Array<{ date: string; downloads: number }>;
  releases: Array<{ version: string; publishedDate: string; platform?: string }>;
  annotations: Array<{ id: string; eventDate: string; title: string; category?: string }>;
  syncErrorsByDate?: Map<string, number>;
}): AnomalyDetectionResult {
  const sorted = [...input.dailyTotals].sort((a, b) => a.date.localeCompare(b.date));
  const anomalies: DownloadAnomaly[] = [];

  for (let i = 5; i < sorted.length; i++) {
    const windowStart = Math.max(0, i - 14);
    const windowVals = sorted.slice(windowStart, i).map((d) => d.downloads);
    const cur = sorted[i];

    const mean =
      windowVals.reduce((s, v) => s + v, 0) / Math.max(1, windowVals.length);
    const med = median(windowVals);
    const baseline = Number((med * 0.7 + mean * 0.3).toFixed(1));
    const absDeviations = windowVals.map((v) => Math.abs(v - med));
    const mad = median(absDeviations);
    const robustStd = 1.4826 * mad;
    const safeStd = Math.max(robustStd, Math.max(3, baseline * 0.14));
    const zScore = Number(((cur.downloads - baseline) / safeStd).toFixed(2));
    const multiplier = baseline > 0 ? Number((cur.downloads / baseline).toFixed(2)) : 0;

    const isSurge =
      cur.downloads - baseline >= 10 &&
      ((baseline > 0 && cur.downloads >= baseline * 1.65 && zScore >= 1.9) ||
        (baseline <= 1 && cur.downloads >= 25));

    const isDrop =
      baseline >= 20 &&
      cur.downloads <= baseline * 0.45 &&
      zScore <= -1.75;

    if (!isSurge && !isDrop) continue;

    const kind: AnomalyKind = isSurge ? 'surge' : 'drop';

    let attribution: AnomalyAttribution = 'unattributed';
    let attributionTitle = isSurge ? '自然爆发 / 待归因' : '未知流量回落';
    let attributionDetail = isSurge
      ? '近两日未记录发版或运营事件，建议补录推广文章或社群传播记录以沉淀 ROI。'
      : '未监测到采集报错，可能受节假日或周末周期影响。';

    let syncErrorCount = 0;
    if (input.syncErrorsByDate) {
      for (let off = -1; off <= 1; off++) {
        syncErrorCount += input.syncErrorsByDate.get(addUtcDays(cur.date, off)) ?? 0;
      }
    }

    const matchedRelease = input.releases.find(
      (r) => Math.abs(diffUtcDays(r.publishedDate, cur.date)) <= 2
    );
    const matchedAnnotation = input.annotations.find(
      (a) => Math.abs(diffUtcDays(a.eventDate, cur.date)) <= 2
    );

    if (kind === 'drop' && syncErrorCount > 0) {
      attribution = 'sync_outage';
      attributionTitle = `同步异常 (${syncErrorCount} 次失败)`;
      attributionDetail =
        '异常日期前后存在目标同步报错（超时/限流），建议检查「采集日志」或网络代理配置。';
    } else if (kind === 'surge' && matchedAnnotation) {
      attribution = 'event_driven';
      attributionTitle = `运营事件 · ${matchedAnnotation.title}`;
      attributionDetail = `命中 ${matchedAnnotation.eventDate} 标注的运营推广事件，引发显著脉冲增长。`;
    } else if (kind === 'surge' && matchedRelease) {
      attribution = 'release_driven';
      attributionTitle = `版本发布 · v${matchedRelease.version.replace(/^v/i, '')}`;
      attributionDetail = `紧邻 ${matchedRelease.publishedDate} 新版本发布窗口，由升级与发版曝光驱动。`;
    } else if (kind === 'drop' && matchedAnnotation) {
      attribution = 'event_driven';
      attributionTitle = `关联事件 · ${matchedAnnotation.title}`;
      attributionDetail = `可能与 ${matchedAnnotation.eventDate} 记录的事件波动相关。`;
    }

    anomalies.push({
      id: `${cur.date}:${kind}`,
      date: cur.date,
      kind,
      downloads: cur.downloads,
      baselineAvg: Math.round(baseline),
      multiplier,
      zScore,
      attribution,
      attributionTitle,
      attributionDetail,
    });
  }

  const recent30 = sorted.slice(-30).map((d) => d.downloads);
  const rMean =
    recent30.reduce((s, v) => s + v, 0) / Math.max(1, recent30.length);
  const rVar =
    recent30.reduce((s, v) => s + Math.pow(v - rMean, 2), 0) /
    Math.max(1, recent30.length);
  const cv = rMean > 0 ? Math.sqrt(rVar) / rMean : 0;
  const volatilityIndex = Math.min(100, Math.round(cv * 100));

  const sortedAnomalies = [...anomalies].sort((a, b) => b.date.localeCompare(a.date));
  const surgeCount = sortedAnomalies.filter((a) => a.kind === 'surge').length;
  const dropCount = sortedAnomalies.filter((a) => a.kind === 'drop').length;
  const attributedCount = sortedAnomalies.filter(
    (a) => a.attribution !== 'unattributed'
  ).length;
  const attributedRatePct =
    sortedAnomalies.length > 0
      ? Math.round((attributedCount / sortedAnomalies.length) * 100)
      : 100;

  return {
    anomalies: sortedAnomalies.slice(0, 20),
    totalAnomalies: sortedAnomalies.length,
    surgeCount,
    dropCount,
    attributedCount,
    attributedRatePct,
    volatilityIndex,
  };
}

export function computeChannelIntelligence(input: {
  targets: Array<{
    id: string;
    platform: string;
    identifier: string;
    countsTowardTotal: boolean;
    latestCumulative: number;
    latestSecondaryCumulative: number;
    latestVersion: string | null;
  }>;
  metrics: Array<{
    targetId: string;
    metricDate: string;
    dailyDownloads: number;
    extraJson: string | null;
  }>;
  totalStars: number;
  totalCumulative: number;
  endDate: string;
}): ChannelIntelligenceResult {
  const countedTargets = input.targets.filter((t) => t.countsTowardTotal);
  const targetById = new Map(countedTargets.map((t) => [t.id, t]));

  const d7Start = addUtcDays(input.endDate, -6);
  const d30Start = addUtcDays(input.endDate, -29);

  const npmByDate = new Map<string, number>();
  const mirrorByDate = new Map<string, number>();
  const plat7d = new Map<string, number>();
  const platPrev23d = new Map<string, number>();

  let latestMirrorVersions: Record<string, number> | null = null;
  let latestMirrorVersionDate = '';

  for (const m of input.metrics) {
    const t = targetById.get(m.targetId);
    if (!t) continue;

    if (t.platform === 'npm') {
      npmByDate.set(m.metricDate, (npmByDate.get(m.metricDate) ?? 0) + m.dailyDownloads);
    } else if (t.platform === 'npmmirror') {
      mirrorByDate.set(
        m.metricDate,
        (mirrorByDate.get(m.metricDate) ?? 0) + m.dailyDownloads
      );
      if (m.extraJson && m.metricDate >= latestMirrorVersionDate) {
        try {
          const parsed = JSON.parse(m.extraJson) as {
            versions?: Record<string, number>;
          };
          if (parsed.versions && Object.keys(parsed.versions).length > 0) {
            latestMirrorVersions = parsed.versions;
            latestMirrorVersionDate = m.metricDate;
          }
        } catch {
          // ignore malformed extraJson
        }
      }
    }

    if (m.metricDate >= d7Start && m.metricDate <= input.endDate) {
      plat7d.set(t.platform, (plat7d.get(t.platform) ?? 0) + m.dailyDownloads);
    } else if (m.metricDate >= d30Start && m.metricDate < d7Start) {
      platPrev23d.set(
        t.platform,
        (platPrev23d.get(t.platform) ?? 0) + m.dailyDownloads
      );
    }
  }

  const allMirrorDates = Array.from(
    new Set([...npmByDate.keys(), ...mirrorByDate.keys()])
  ).sort();

  const mirrorShareTrend: MirrorSharePoint[] = [];
  let sumNpm30 = 0;
  let sumMirror30 = 0;
  let sumNpm7 = 0;
  let sumMirror7 = 0;

  for (const date of allMirrorDates) {
    const npmVal = npmByDate.get(date) ?? 0;
    const mirrorVal = mirrorByDate.get(date) ?? 0;
    const total = npmVal + mirrorVal;
    const share = total > 0 ? Number(((mirrorVal / total) * 100).toFixed(1)) : 0;
    mirrorShareTrend.push({
      date,
      npm: npmVal,
      npmmirror: mirrorVal,
      mirrorSharePct: share,
    });

    if (date >= d30Start && date <= input.endDate) {
      sumNpm30 += npmVal;
      sumMirror30 += mirrorVal;
    }
    if (date >= d7Start && date <= input.endDate) {
      sumNpm7 += npmVal;
      sumMirror7 += mirrorVal;
    }
  }

  const hasMirrorComparison =
    countedTargets.some((t) => t.platform === 'npm') &&
    countedTargets.some((t) => t.platform === 'npmmirror');

  const total30MirrorPair = sumNpm30 + sumMirror30;
  const total7MirrorPair = sumNpm7 + sumMirror7;
  const mirrorShare30dPct =
    hasMirrorComparison && total30MirrorPair > 0
      ? Number(((sumMirror30 / total30MirrorPair) * 100).toFixed(1))
      : null;
  const mirrorShare7dPct =
    hasMirrorComparison && total7MirrorPair > 0
      ? Number(((sumMirror7 / total7MirrorPair) * 100).toFixed(1))
      : null;
  const mirrorShareDeltaPct =
    mirrorShare7dPct !== null && mirrorShare30dPct !== null
      ? Number((mirrorShare7dPct - mirrorShare30dPct).toFixed(1))
      : null;

  const total7dAll = Array.from(plat7d.values()).reduce((s, v) => s + v, 0);
  const totalPrev23dAll = Array.from(platPrev23d.values()).reduce((s, v) => s + v, 0);
  const distinctPlatforms = Array.from(
    new Set(countedTargets.map((t) => t.platform))
  ) as PlatformType[];

  const channelShifts: ChannelShiftItem[] = distinctPlatforms
    .map((plat) => {
      const d7 = plat7d.get(plat) ?? 0;
      const d23 = platPrev23d.get(plat) ?? 0;
      const share7dPct =
        total7dAll > 0 ? Number(((d7 / total7dAll) * 100).toFixed(1)) : 0;
      const sharePrev23dPct =
        totalPrev23dAll > 0 ? Number(((d23 / totalPrev23dAll) * 100).toFixed(1)) : 0;
      return {
        platform: plat,
        label: PLATFORM_LABELS[plat] ?? plat,
        color: PLATFORM_COLORS[plat] ?? '#71717A',
        share7dPct,
        sharePrev23dPct,
        shiftPct: Number((share7dPct - sharePrev23dPct).toFixed(1)),
        downloads7d: d7,
      };
    })
    .sort((a, b) => b.downloads7d - a.downloads7d);

  let vscodeInstalls = 0;
  let vscodeUpdates = 0;
  for (const t of countedTargets) {
    if (t.platform === 'vscode') {
      vscodeInstalls += t.latestCumulative;
      vscodeUpdates += t.latestSecondaryCumulative;
    }
  }
  const vscodeStickinessRatio =
    vscodeInstalls > 0 ? Number((vscodeUpdates / vscodeInstalls).toFixed(2)) : null;

  let topVersion: string | null = null;
  let topVersionSharePct: number | null = null;
  let activeVersionCount = 0;
  let topVersions: Array<{ version: string; downloads: number; sharePct: number }> = [];

  if (latestMirrorVersions) {
    const entries = Object.entries(latestMirrorVersions)
      .filter(([, cnt]) => cnt > 0)
      .sort((a, b) => b[1] - a[1]);
    activeVersionCount = entries.length;
    const sumVer = entries.reduce((s, [, cnt]) => s + cnt, 0);
    if (entries.length > 0 && sumVer > 0) {
      topVersion = entries[0][0];
      topVersionSharePct = Number(((entries[0][1] / sumVer) * 100).toFixed(1));
      topVersions = entries.slice(0, 5).map(([version, downloads]) => ({
        version,
        downloads,
        sharePct: Number(((downloads / sumVer) * 100).toFixed(1)),
      }));
    }
  }

  const downloadsPerStar =
    input.totalStars > 0 ? Math.round(input.totalCumulative / input.totalStars) : null;

  const insights: string[] = [];
  if (mirrorShare30dPct !== null) {
    const deltaDesc =
      mirrorShareDeltaPct !== null && Math.abs(mirrorShareDeltaPct) >= 1
        ? `（近 7 日较 30 日均值 ${mirrorShareDeltaPct > 0 ? '+' : ''}${mirrorShareDeltaPct}%）`
        : '';
    insights.push(
      `中国区 npmmirror 近 30 日占 npm 生态下载量的 ${mirrorShare30dPct}%${deltaDesc}，国内开发者触达表现清晰可量化。`
    );
  }
  if (channelShifts.length > 1) {
    const topRising = [...channelShifts].sort((a, b) => b.shiftPct - a.shiftPct)[0];
    if (topRising && topRising.shiftPct >= 1.5) {
      insights.push(
        `近 7 日渠道份额提升最快的是 ${topRising.label}（占比升至 ${topRising.share7dPct}%，+${topRising.shiftPct}%）。`
      );
    }
  }
  if (topVersion && topVersionSharePct !== null) {
    insights.push(
      `npmmirror 最新采样日中主流版本 v${topVersion} 占 ${topVersionSharePct}%（活跃前 ${activeVersionCount} 个版本），${
        topVersionSharePct >= 65
          ? '用户版本迁移集中度高，升级响应迅速。'
          : '长尾旧版本仍有分散使用，可考虑在文档补充升级提示。'
      }`
    );
  }
  if (vscodeStickinessRatio !== null && vscodeInstalls > 0) {
    insights.push(
      `VS Code 扩展历史「自动更新/纯安装」比率为 ${vscodeStickinessRatio}x，${
        vscodeStickinessRatio >= 1.5
          ? '老用户长期留存与高频迭代黏性极强。'
          : '当前仍以新用户安装扩张为主。'
      }`
    );
  }
  if (insights.length === 0) {
    insights.push(
      '继续保持多渠道持续同步，累计 7 天以上数据后将自动解锁镜像占比趋势与版本集中度研判。'
    );
  }

  return {
    hasMirrorComparison,
    mirrorShare30dPct,
    mirrorShare7dPct,
    mirrorShareDeltaPct,
    mirrorShareTrend: mirrorShareTrend.slice(-30),
    channelShifts,
    efficiency: {
      downloadsPerStar,
      vscodeInstalls,
      vscodeUpdates,
      vscodeStickinessRatio,
      topVersion,
      topVersionSharePct,
      activeVersionCount,
      topVersions,
    },
    insights: insights.slice(0, 4),
  };
}

export function simulateGrowthScenarios(
  params: GrowthSimulationParams,
  startDate = new Date().toISOString().slice(0, 10)
): GrowthSimulationResult {
  const horizon = Math.max(7, Math.min(365, Math.round(params.horizonDays)));
  const current = Math.max(0, Math.round(params.currentCumulative));
  const dailyBase = Math.max(0, params.dailyBaseline);
  const goal = Math.max(current + 1, Math.round(params.goalTarget));
  const releasesPerMonth = Math.max(0, Math.min(12, params.releasesPerMonth));
  const releaseLiftRatio = Math.max(0, Math.min(3, params.releaseLiftPct / 100));
  const weeklyRate = Math.max(-0.5, Math.min(1, params.weeklyCompoundingPct / 100));
  const promoSpikes = Math.max(0, Math.min(12, Math.round(params.promoSpikes)));

  const releaseInterval = releasesPerMonth > 0 ? 30 / releasesPerMonth : null;
  const promoSpacing = promoSpikes > 0 ? horizon / (promoSpikes + 1) : null;

  const dates: string[] = [];
  const baselineCumulative: number[] = [];
  const simulatedCumulative: number[] = [];
  const requiredCumulative: number[] = [];

  let baseRunning = current;
  let simRunning = current;
  let baselineEtaDays: number | null = current >= goal ? 0 : null;
  let simulatedEtaDays: number | null = current >= goal ? 0 : null;

  const maxSearchDays = Math.max(horizon, 730);
  const remainingToGoal = Math.max(0, goal - current);
  const requiredDailyAvg = Math.ceil(remainingToGoal / horizon);

  for (let day = 1; day <= maxSearchDays; day++) {
    const baseDaily = Math.max(0, dailyBase + params.baselineSlope * 0.45 * day);
    baseRunning += baseDaily;

    let releaseBoost = 0;
    if (releaseInterval !== null && releaseLiftRatio > 0) {
      const mod = day % releaseInterval;
      if (mod >= 0 && mod < 7) {
        releaseBoost = releaseLiftRatio * Math.exp(-mod / 3.2);
      }
    }

    let promoBoost = 0;
    if (promoSpacing !== null && day <= horizon) {
      for (let p = 1; p <= promoSpikes; p++) {
        const center = Math.round(p * promoSpacing);
        const delta = day - center;
        if (delta >= 0 && delta < 5) {
          promoBoost += 0.45 * Math.exp(-delta / 2.2);
        }
      }
    }

    const compoundFactor = Math.pow(1 + weeklyRate, day / 7);
    const simDaily = Math.max(
      0,
      dailyBase * compoundFactor * (1 + releaseBoost + promoBoost)
    );
    simRunning += simDaily;

    if (baselineEtaDays === null && baseRunning >= goal) {
      baselineEtaDays = day;
    }
    if (simulatedEtaDays === null && simRunning >= goal) {
      simulatedEtaDays = day;
    }

    if (day <= horizon) {
      dates.push(addUtcDays(startDate, day));
      baselineCumulative.push(Math.round(baseRunning));
      simulatedCumulative.push(Math.round(simRunning));
      requiredCumulative.push(Math.round(current + (remainingToGoal * day) / horizon));
    }
  }

  const baselineFinal = baselineCumulative[baselineCumulative.length - 1] ?? current;
  const simulatedFinal = simulatedCumulative[simulatedCumulative.length - 1] ?? current;
  const simulatedDailyAvg = Math.round((simulatedFinal - current) / horizon);
  const daysSaved =
    baselineEtaDays !== null && simulatedEtaDays !== null
      ? baselineEtaDays - simulatedEtaDays
      : null;

  return {
    dates,
    baselineCumulative,
    simulatedCumulative,
    requiredCumulative,
    baselineFinal,
    simulatedFinal,
    baselineEtaDays,
    simulatedEtaDays,
    daysSaved,
    requiredDailyAvg,
    simulatedDailyAvg,
    gapDaily: Math.max(0, requiredDailyAvg - simulatedDailyAvg),
    achievable: simulatedFinal >= goal,
  };
}
