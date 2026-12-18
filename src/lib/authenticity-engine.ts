import { diffUtcDays } from '@/collectors/delta-engine';

export type AuthenticityPreset = 'conservative' | 'balanced' | 'relaxed';

export interface AuthenticityPresetSpec {
  id: AuthenticityPreset;
  label: string;
  description: string;
  floorQuantile: number;
  baseBotCeiling: number;
  npmBotRetention: number;
  releaseBurstMultiplier: number;
  resonanceThreshold: number;
}

export const AUTHENTICITY_PRESETS: Record<AuthenticityPreset, AuthenticityPresetSpec> = {
  conservative: {
    id: 'conservative',
    label: '严格挤水分',
    description: '取静默期 P30 底噪、最高剥离 80/日爬虫基线，发版孤立尖峰从严削峰',
    floorQuantile: 0.3,
    baseBotCeiling: 80,
    npmBotRetention: 0.0,
    releaseBurstMultiplier: 1.6,
    resonanceThreshold: 1.35,
  },
  balanced: {
    id: 'balanced',
    label: '均衡推荐',
    description: '取静默期 P20 底噪、封顶 65/日爬虫基线并保留 15% 长尾自然量，兼顾敏感度与抗误伤',
    floorQuantile: 0.2,
    baseBotCeiling: 65,
    npmBotRetention: 0.15,
    releaseBurstMultiplier: 1.8,
    resonanceThreshold: 1.3,
  },
  relaxed: {
    id: 'relaxed',
    label: '宽松去噪',
    description: '取静默期 P10 底噪、封顶 45/日并保留 35% 长尾自然量，仅剥离最明显机器流量',
    floorQuantile: 0.1,
    baseBotCeiling: 45,
    npmBotRetention: 0.35,
    releaseBurstMultiplier: 2.2,
    resonanceThreshold: 1.25,
  },
};

export interface AuthorDeductionManualLog {
  id: string;
  projectId: string;
  date: string;
  platform: 'npm' | 'npmmirror' | 'github_release' | 'all';
  count: number;
  note: string;
}

export interface ProjectAuthenticityConfig {
  preset: AuthenticityPreset;
  perReleaseNpm: number;
  perReleaseMirror: number;
  perReleaseGithub: number;
}

export const DEFAULT_PROJECT_AUTHENTICITY_CONFIG: ProjectAuthenticityConfig = {
  preset: 'balanced',
  perReleaseNpm: 0,
  perReleaseMirror: 2,
  perReleaseGithub: 1,
};

export interface AuthenticityStoredConfig {
  defaultPreset: AuthenticityPreset;
  byProject: Record<string, Partial<ProjectAuthenticityConfig>>;
  manualLogs: AuthorDeductionManualLog[];
}

export interface DailyChannelRow {
  date: string;
  npm: number;
  npmmirror: number;
  github_release: number;
  vscode: number;
  openvsx: number;
}

export interface AuthenticityDayBreakdown {
  date: string;
  rawTotal: number;
  npmRaw: number;
  highSignalRaw: number;
  highSignalNet: number;
  npmBotFloor: number;
  releaseBotSpike: number;
  authorDeducted: number;
  estimatedReal: number;
  isReleaseWindow: boolean;
  isAnnotationWindow: boolean;
  releaseVersions: string[];
}

export interface ScoreDimension {
  key: 'channelPurity' | 'starRatioHealth' | 'releaseStability' | 'crossSourceEvidence';
  label: string;
  score: number;
  maxScore: 25;
  detail: string;
}

export interface HonestStatementItem {
  id: 'readme' | 'resume' | 'interview';
  title: string;
  subtitle: string;
  content: string;
}

export interface AuthenticitySummary {
  rawTotal: number;
  estimatedReal: number;
  conservativeReal: number;
  balancedReal: number;
  relaxedReal: number;
  highSignalRaw: number;
  highSignalNet: number;
  highSignalSharePct: number;
  npmRawTotal: number;
  npmNetTotal: number;
  totalNpmBotFloor: number;
  totalReleaseBotSpike: number;
  totalAuthorDeducted: number;
  noisePct: number;
  downloadsPerStarRaw: number | null;
  downloadsPerStarReal: number | null;
  daysCount: number;
  quietDaysCount: number;
  releaseEventsCount: number;
}

export interface AuthenticityReport {
  preset: AuthenticityPreset;
  presetSpec: AuthenticityPresetSpec;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  dimensions: ScoreDimension[];
  summary: AuthenticitySummary;
  dailySeries: AuthenticityDayBreakdown[];
  statements: HonestStatementItem[];
}

export interface ComputeAuthenticityInput {
  projectName: string;
  preset: AuthenticityPreset;
  dailyRows: DailyChannelRow[];
  releases: Array<{ version: string; publishedDate: string; platform?: string }>;
  annotations: Array<{ id: string; eventDate: string; title: string; category?: string }>;
  totalStars: number;
  hasGitHubRepo: boolean;
  authorConfig: {
    perReleaseNpm: number;
    perReleaseMirror: number;
    perReleaseGithub: number;
    manualLogs: AuthorDeductionManualLog[];
  };
  trafficSummary?: {
    totalViewsUniques: number;
    totalClonesUniques: number;
    archivedDays: number;
  };
}

function quantile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 1) return sorted[0];
  const pos = Math.max(0, Math.min(1, q)) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  const weight = pos - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

function median(values: number[]): number {
  return quantile(values, 0.5);
}

function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length < 5 || xs.length !== ys.length) return null;
  const n = xs.length;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;
  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const denom = Math.sqrt(denX * denY);
  if (denom <= 1e-9) return null;
  return Math.max(-1, Math.min(1, num / denom));
}

function normalizeVersion(ver: string): string {
  return ver.trim().replace(/^v/i, '').toLowerCase();
}

interface UniqueReleaseDayInfo {
  date: string;
  versions: string[];
}

function deduplicateReleases(
  releases: Array<{ version: string; publishedDate: string }>
): UniqueReleaseDayInfo[] {
  const byDate = new Map<string, Set<string>>();
  for (const rel of releases) {
    if (!rel.publishedDate) continue;
    const normVer = normalizeVersion(rel.version || 'release');
    const set = byDate.get(rel.publishedDate) ?? new Set<string>();
    set.add(normVer);
    byDate.set(rel.publishedDate, set);
  }
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, set]) => ({ date, versions: Array.from(set) }));
}

function runDenoisePass(
  preset: AuthenticityPreset,
  sortedRows: DailyChannelRow[],
  uniqueReleases: UniqueReleaseDayInfo[],
  annotations: Array<{ eventDate: string }>,
  authorConfig: ComputeAuthenticityInput['authorConfig']
): {
  dailySeries: AuthenticityDayBreakdown[];
  quietDaysCount: number;
  releaseEventsCount: number;
  totals: {
    rawTotal: number;
    estimatedReal: number;
    highSignalRaw: number;
    highSignalNet: number;
    npmRawTotal: number;
    npmNetTotal: number;
    totalNpmBotFloor: number;
    totalReleaseBotSpike: number;
    totalAuthorDeducted: number;
  };
} {
  const spec = AUTHENTICITY_PRESETS[preset];
  const releaseByDate = new Map<string, string[]>(
    uniqueReleases.map((r) => [r.date, r.versions])
  );
  const manualLogsByDate = new Map<string, AuthorDeductionManualLog[]>();
  for (const log of authorConfig.manualLogs) {
    if (!log.date || !Number.isFinite(log.count) || log.count <= 0) continue;
    const list = manualLogsByDate.get(log.date) ?? [];
    list.push(log);
    manualLogsByDate.set(log.date, list);
  }

  const annotatedMeta = sortedRows.map((row) => {
    const highSignalRaw =
      Math.max(0, row.npmmirror) +
      Math.max(0, row.github_release) +
      Math.max(0, row.vscode) +
      Math.max(0, row.openvsx);
    const npmRaw = Math.max(0, row.npm);
    const rawTotal = highSignalRaw + npmRaw;

    const releaseVersions = releaseByDate.get(row.date) ?? [];
    const isReleaseWindow = uniqueReleases.some((r) => {
      const diff = diffUtcDays(r.date, row.date);
      return diff >= 0 && diff <= 1;
    });
    const isAnnotationWindow = annotations.some((a) => {
      const diff = diffUtcDays(a.eventDate, row.date);
      return diff >= 0 && diff <= 2;
    });
    const isQuietNpmDay = !isReleaseWindow && !isAnnotationWindow && npmRaw > 0;

    return {
      row,
      highSignalRaw,
      npmRaw,
      rawTotal,
      releaseVersions,
      isReleaseWindow,
      isAnnotationWindow,
      isQuietNpmDay,
    };
  });

  const allQuietRows = annotatedMeta.filter((m) => m.isQuietNpmDay);
  const allPositiveNpmRows = annotatedMeta.filter((m) => m.npmRaw > 0);
  const releaseEventsCount = uniqueReleases.filter((r) =>
    sortedRows.some((row) => row.date === r.date)
  ).length;

  let rawTotalSum = 0;
  let estimatedRealSum = 0;
  let highSignalRawSum = 0;
  let highSignalNetSum = 0;
  let npmRawSum = 0;
  let npmNetSum = 0;
  let totalNpmBotFloor = 0;
  let totalReleaseBotSpike = 0;
  let totalAuthorDeducted = 0;

  const dailySeries: AuthenticityDayBreakdown[] = annotatedMeta.map((item, idx) => {
    const { row, highSignalRaw, npmRaw, rawTotal, releaseVersions, isReleaseWindow, isAnnotationWindow } =
      item;

    let npmBotFloor = 0;
    let releaseBotSpike = 0;

    // Collect rolling 30d quiet window up to idx
    const windowQuiet: typeof annotatedMeta = [];
    for (let j = idx; j >= 0; j--) {
      const candidate = annotatedMeta[j];
      const gap = diffUtcDays(candidate.row.date, row.date);
      if (gap > 29) break;
      if (candidate.isQuietNpmDay) {
        windowQuiet.push(candidate);
      }
    }
    const quietPool =
      windowQuiet.length >= 5
        ? windowQuiet
        : allQuietRows.length > 0
          ? allQuietRows
          : allPositiveNpmRows;

    const quietNpmValues = quietPool.map((q) => q.npmRaw);
    const quietHighValues = quietPool.map((q) => q.highSignalRaw);

    if (npmRaw > 0 && quietNpmValues.length > 0) {
      const qFloor = quantile(quietNpmValues, spec.floorQuantile);
      const rawFloorCandidate = Math.min(qFloor, spec.baseBotCeiling);
      npmBotFloor = Math.round(
        Math.min(npmRaw, rawFloorCandidate * (1 - spec.npmBotRetention))
      );
    }

    const npmAfterFloor = Math.max(0, npmRaw - npmBotFloor);

    if (isReleaseWindow && !isAnnotationWindow && npmRaw > 0 && quietNpmValues.length > 0) {
      const quietNpmMed = Math.max(10, median(quietNpmValues));
      const quietHighMed = median(quietHighValues);

      const isBurst =
        npmRaw >= quietNpmMed * spec.releaseBurstMultiplier &&
        npmRaw - quietNpmMed >= 25;

      if (isBurst) {
        const npmRatio = npmRaw / quietNpmMed;
        const highRatio =
          quietHighMed > 0
            ? highSignalRaw / quietHighMed
            : highSignalRaw >= 15
              ? 2.0
              : 1.0;

        const isIsolated =
          highRatio < spec.resonanceThreshold || npmRatio > highRatio * 2.2;

        if (isIsolated) {
          const allowedNpm = Math.round(
            quietNpmMed * Math.min(npmRatio, Math.max(1.2, highRatio))
          );
          releaseBotSpike = Math.max(0, Math.min(npmAfterFloor, npmRaw - allowedNpm));
        }
      }
    }

    let remNpm = Math.max(0, npmRaw - npmBotFloor - releaseBotSpike);
    let remMirror = Math.max(0, row.npmmirror);
    let remGh = Math.max(0, row.github_release);
    let remOther = Math.max(0, row.vscode) + Math.max(0, row.openvsx);

    let authorDeducted = 0;
    const relCount = releaseVersions.length;
    if (relCount > 0) {
      const autoNpm = Math.min(remNpm, relCount * Math.max(0, Math.round(authorConfig.perReleaseNpm)));
      remNpm -= autoNpm;
      authorDeducted += autoNpm;

      const autoMirror = Math.min(
        remMirror,
        relCount * Math.max(0, Math.round(authorConfig.perReleaseMirror))
      );
      remMirror -= autoMirror;
      authorDeducted += autoMirror;

      const autoGh = Math.min(
        remGh,
        relCount * Math.max(0, Math.round(authorConfig.perReleaseGithub))
      );
      remGh -= autoGh;
      authorDeducted += autoGh;
    }

    const dayManualLogs = manualLogsByDate.get(row.date) ?? [];
    for (const log of dayManualLogs) {
      let left = Math.max(0, Math.round(log.count));
      if (left === 0) continue;
      if (log.platform === 'npm') {
        const d = Math.min(remNpm, left);
        remNpm -= d;
        authorDeducted += d;
      } else if (log.platform === 'npmmirror') {
        const d = Math.min(remMirror, left);
        remMirror -= d;
        authorDeducted += d;
      } else if (log.platform === 'github_release') {
        const d = Math.min(remGh, left);
        remGh -= d;
        authorDeducted += d;
      } else {
        const dMirror = Math.min(remMirror, left);
        remMirror -= dMirror;
        left -= dMirror;
        authorDeducted += dMirror;

        const dGh = Math.min(remGh, left);
        remGh -= dGh;
        left -= dGh;
        authorDeducted += dGh;

        const dNpm = Math.min(remNpm, left);
        remNpm -= dNpm;
        left -= dNpm;
        authorDeducted += dNpm;

        const dOther = Math.min(remOther, left);
        remOther -= dOther;
        authorDeducted += dOther;
      }
    }

    const highSignalNet = Math.max(0, remMirror + remGh + remOther);
    const estimatedReal = Math.max(0, remNpm + highSignalNet);

    rawTotalSum += rawTotal;
    estimatedRealSum += estimatedReal;
    highSignalRawSum += highSignalRaw;
    highSignalNetSum += highSignalNet;
    npmRawSum += npmRaw;
    npmNetSum += remNpm;
    totalNpmBotFloor += npmBotFloor;
    totalReleaseBotSpike += releaseBotSpike;
    totalAuthorDeducted += authorDeducted;

    return {
      date: row.date,
      rawTotal,
      npmRaw,
      highSignalRaw,
      highSignalNet,
      npmBotFloor,
      releaseBotSpike,
      authorDeducted,
      estimatedReal,
      isReleaseWindow,
      isAnnotationWindow,
      releaseVersions,
    };
  });

  return {
    dailySeries,
    quietDaysCount: allQuietRows.length,
    releaseEventsCount,
    totals: {
      rawTotal: rawTotalSum,
      estimatedReal: estimatedRealSum,
      highSignalRaw: highSignalRawSum,
      highSignalNet: highSignalNetSum,
      npmRawTotal: npmRawSum,
      npmNetTotal: npmNetSum,
      totalNpmBotFloor,
      totalReleaseBotSpike,
      totalAuthorDeducted,
    },
  };
}

function buildHonestStatements(params: {
  projectName: string;
  summary: AuthenticitySummary;
  totalStars: number;
  hasGitHubRepo: boolean;
  trafficSummary?: {
    totalViewsUniques: number;
    totalClonesUniques: number;
    archivedDays: number;
  };
}): HonestStatementItem[] {
  const { projectName, summary, totalStars, hasGitHubRepo, trafficSummary } = params;
  const lowBound = Math.min(summary.conservativeReal, summary.balancedReal);
  const highBound = Math.max(summary.conservativeReal, summary.balancedReal);
  const hasTraffic = Boolean(
    trafficSummary &&
      trafficSummary.archivedDays > 0 &&
      (trafficSummary.totalViewsUniques > 0 || trafficSummary.totalClonesUniques > 0)
  );
  const starText = hasGitHubRepo && totalStars > 0 ? `（GitHub ${totalStars} Stars）` : '';

  const trafficClause = hasTraffic
    ? `；GitHub 官方去重归档期内累计独立访客 ${trafficSummary!.totalViewsUniques} 人、独立克隆 ${trafficSummary!.totalClonesUniques} 人`
    : '';

  const readmeContent =
    summary.rawTotal === 0
      ? `${projectName} 当前时间窗口暂无下载记录，完成渠道同步后将自动生成可对外展示的分布统计摘要。`
      : `${projectName} 已发布至多平台分发渠道${starText}。统计周期内全渠道原始分发下载 ${summary.rawTotal.toLocaleString('en-US')} 次，其中高信噪比渠道（镜像/Releases/扩展市场）净分发 ${summary.highSignalNet.toLocaleString('en-US')} 次${trafficClause}。`;

  const resumeContent =
    summary.rawTotal === 0
      ? `完成 ${projectName} 的多渠道工程化发布与版本迭代（当前区间暂无下载样本）。`
      : `主导 ${projectName} 开源发布与版本演进${starText}，累计多渠道分发 ${summary.rawTotal.toLocaleString('en-US')} 次；基于静默期爬虫底噪剥离、发版孤立尖峰削峰与维护自测扣减后，高信噪比净下载 ${summary.highSignalNet.toLocaleString('en-US')} 次，估算有效终端下载约 ${lowBound.toLocaleString('en-US')}–${highBound.toLocaleString('en-US')} 次${trafficClause}。`;

  const interviewContent =
    summary.rawTotal === 0
      ? `暂无样本时，建议先向面试官重点说明产品架构、去重采集机制与本地 SQLite 归档设计。`
      : `拆解口径时可坦诚说明：平台原始总计 ${summary.rawTotal.toLocaleString('en-US')} 次包含 npm 生态常态扫描底噪（约 ${summary.totalNpmBotFloor.toLocaleString('en-US')} 次）、发版窗口孤立镜像拉取尖峰（约 ${summary.totalReleaseBotSpike.toLocaleString('en-US')} 次）及作者维护自测扣减（${summary.totalAuthorDeducted.toLocaleString('en-US')} 次），总去噪比例约 ${summary.noisePct}%。高信噪比渠道净量 ${summary.highSignalNet.toLocaleString('en-US')} 次配合${hasTraffic ? ` GitHub Traffic 官方去重 ${trafficSummary!.totalClonesUniques} 独立克隆 / ${trafficSummary!.totalViewsUniques} 独立访客` : '多渠道趋势共振与 Star 增量'}，更能反映真实终端采用规模。`;

  return [
    {
      id: 'readme',
      title: 'README 展示版',
      subtitle: '适合放在项目简介或开源主页，口径明确不误导',
      content: readmeContent,
    },
    {
      id: 'resume',
      title: '求职简历严谨版',
      subtitle: '兼顾工程说服力与数据诚实度，经得起技术面试追问',
      content: resumeContent,
    },
    {
      id: 'interview',
      title: '面试追问拆解要点',
      subtitle: '当面试官追问“npm 下载是不是爬虫/自己刷的”时的标准回答',
      content: interviewContent,
    },
  ];
}

export function computeAuthenticityReport(
  input: ComputeAuthenticityInput
): AuthenticityReport {
  const sortedRows = [...input.dailyRows].sort((a, b) => a.date.localeCompare(b.date));
  const uniqueReleases = deduplicateReleases(input.releases);

  const activePass = runDenoisePass(
    input.preset,
    sortedRows,
    uniqueReleases,
    input.annotations,
    input.authorConfig
  );

  const conservativePass =
    input.preset === 'conservative'
      ? activePass
      : runDenoisePass(
          'conservative',
          sortedRows,
          uniqueReleases,
          input.annotations,
          input.authorConfig
        );

  const balancedPass =
    input.preset === 'balanced'
      ? activePass
      : runDenoisePass(
          'balanced',
          sortedRows,
          uniqueReleases,
          input.annotations,
          input.authorConfig
        );

  const relaxedPass =
    input.preset === 'relaxed'
      ? activePass
      : runDenoisePass(
          'relaxed',
          sortedRows,
          uniqueReleases,
          input.annotations,
          input.authorConfig
        );

  const { totals } = activePass;
  const noiseRemoved = Math.max(0, totals.rawTotal - totals.estimatedReal);
  const noisePct =
    totals.rawTotal > 0
      ? Number(((noiseRemoved / totals.rawTotal) * 100).toFixed(1))
      : 0;
  const highSignalSharePct =
    totals.rawTotal > 0
      ? Number(((totals.highSignalNet / totals.rawTotal) * 100).toFixed(1))
      : 0;

  const downloadsPerStarRaw =
    input.hasGitHubRepo && input.totalStars > 0
      ? Number((totals.rawTotal / input.totalStars).toFixed(1))
      : null;
  const downloadsPerStarReal =
    input.hasGitHubRepo && input.totalStars > 0
      ? Number((totals.estimatedReal / input.totalStars).toFixed(1))
      : null;

  // Dimension 1: Channel Purity (0-25)
  let channelPurityScore = 15;
  let channelPurityDetail = '暂无下载样本，默认给出中性基准分。';
  if (totals.rawTotal > 0) {
    if (totals.npmRawTotal === 0) {
      channelPurityScore = 25;
      channelPurityDetail = '全部流量来自高信噪比渠道（镜像/Releases/扩展市场），无 npm 爬虫底噪干扰。';
    } else {
      const share = totals.highSignalNet / totals.rawTotal;
      channelPurityScore = Math.max(3, Math.min(25, Math.round(share * 32 + 3)));
      channelPurityDetail = `高信噪比渠道净量占原始总量 ${highSignalSharePct}%（越高代表越不易受 npm 扫描爬虫左右）。`;
    }
  }

  // Dimension 2: Star Ratio Health (0-25)
  let starRatioScore = 15;
  let starRatioDetail = '未关联 GitHub 仓库，按中性基准计分。';
  if (input.hasGitHubRepo && totals.rawTotal > 0) {
    const ratio = totals.rawTotal / Math.max(1, input.totalStars);
    if (ratio <= 250) starRatioScore = 25;
    else if (ratio <= 600) starRatioScore = 20;
    else if (ratio <= 1500) starRatioScore = 14;
    else if (ratio <= 3500) starRatioScore = 8;
    else starRatioScore = 4;
    starRatioDetail = `当前周期「原始下载 / Stars」比值约为 ${Math.round(ratio)}:1（去噪后约 ${Math.round(totals.estimatedReal / Math.max(1, input.totalStars))}:1）。`;
  } else if (input.hasGitHubRepo) {
    starRatioScore = 18;
    starRatioDetail = '已关联 GitHub 仓库，等待积累更多下载样本后评估下载/Star 比。';
  }

  // Dimension 3: Release Stability (0-25)
  let releaseStabilityScore = 22;
  let releaseStabilityDetail = '发版窗口未检测到明显孤立爬虫尖峰。';
  if (totals.rawTotal > 0) {
    const spikeRatio = totals.totalReleaseBotSpike / totals.rawTotal;
    releaseStabilityScore = Math.max(
      2,
      Math.min(25, Math.round(25 * Math.max(0, 1 - spikeRatio * 2.5)))
    );
    releaseStabilityDetail =
      totals.totalReleaseBotSpike > 0
        ? `检测到发版窗口 npm 孤立拉取尖峰约 ${totals.totalReleaseBotSpike.toLocaleString('en-US')} 次（占原始总量 ${((spikeRatio) * 100).toFixed(1)}%）。`
        : '发版前后各渠道节奏平稳或呈同步共振，未出现异常孤立尖峰。';
  }

  // Dimension 4: Cross-source & GitHub Traffic Evidence (0-25)
  const npmSeries: number[] = [];
  const mirrorSeries: number[] = [];
  for (const row of sortedRows) {
    if (row.npm > 0 || row.npmmirror > 0) {
      npmSeries.push(row.npm);
      mirrorSeries.push(row.npmmirror);
    }
  }
  const hasBothNpmAndMirror =
    npmSeries.some((v) => v > 0) && mirrorSeries.some((v) => v > 0);
  const corr = hasBothNpmAndMirror ? pearsonCorrelation(npmSeries, mirrorSeries) : null;
  let corrScore = 8;
  if (corr !== null) {
    corrScore = Math.max(2, Math.min(15, Math.round(((corr + 0.2) / 1.0) * 15)));
  } else if (totals.npmRawTotal === 0 && totals.highSignalNet > 0) {
    corrScore = 13;
  }

  const trafficArchived = Boolean(
    input.trafficSummary &&
      input.trafficSummary.archivedDays > 0 &&
      (input.trafficSummary.totalViewsUniques > 0 ||
        input.trafficSummary.totalClonesUniques > 0)
  );
  const trafficBonus = trafficArchived ? 10 : 0;
  const crossSourceScore = Math.min(25, corrScore + trafficBonus);
  const crossSourceDetail = `${corr !== null ? `npm 与 npmmirror 日趋势相关系数 r=${corr.toFixed(2)}` : '当前为单侧渠道样本'}${trafficArchived ? `；已接入 GitHub Traffic 官方去重数据（+10 实证分）` : '；尚未同步 GitHub Traffic 独立人数（接入后可获 +10 实证分）'}。`;

  const dimensions: ScoreDimension[] = [
    {
      key: 'channelPurity',
      label: '渠道纯净度',
      score: channelPurityScore,
      maxScore: 25,
      detail: channelPurityDetail,
    },
    {
      key: 'starRatioHealth',
      label: '下载 / Star 健康度',
      score: starRatioScore,
      maxScore: 25,
      detail: starRatioDetail,
    },
    {
      key: 'releaseStability',
      label: '发版抗尖峰稳定性',
      score: releaseStabilityScore,
      maxScore: 25,
      detail: releaseStabilityDetail,
    },
    {
      key: 'crossSourceEvidence',
      label: '多源共振与 Traffic 实证',
      score: crossSourceScore,
      maxScore: 25,
      detail: crossSourceDetail,
    },
  ];

  const score = Math.max(
    0,
    Math.min(
      100,
      dimensions.reduce((s, d) => s + d.score, 0)
    )
  );
  const grade: 'A' | 'B' | 'C' | 'D' =
    score >= 80 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';

  const summary: AuthenticitySummary = {
    rawTotal: totals.rawTotal,
    estimatedReal: totals.estimatedReal,
    conservativeReal: conservativePass.totals.estimatedReal,
    balancedReal: balancedPass.totals.estimatedReal,
    relaxedReal: relaxedPass.totals.estimatedReal,
    highSignalRaw: totals.highSignalRaw,
    highSignalNet: totals.highSignalNet,
    highSignalSharePct,
    npmRawTotal: totals.npmRawTotal,
    npmNetTotal: totals.npmNetTotal,
    totalNpmBotFloor: totals.totalNpmBotFloor,
    totalReleaseBotSpike: totals.totalReleaseBotSpike,
    totalAuthorDeducted: totals.totalAuthorDeducted,
    noisePct,
    downloadsPerStarRaw,
    downloadsPerStarReal,
    daysCount: sortedRows.length,
    quietDaysCount: activePass.quietDaysCount,
    releaseEventsCount: activePass.releaseEventsCount,
  };

  const statements = buildHonestStatements({
    projectName: input.projectName,
    summary,
    totalStars: input.totalStars,
    hasGitHubRepo: input.hasGitHubRepo,
    trafficSummary: input.trafficSummary,
  });

  return {
    preset: input.preset,
    presetSpec: AUTHENTICITY_PRESETS[input.preset],
    score,
    grade,
    dimensions,
    summary,
    dailySeries: activePass.dailySeries,
    statements,
  };
}
