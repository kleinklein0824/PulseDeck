import { formatCompactNumber, formatNumber, formatPct } from './format';
import type { MilestoneProjection, ReleaseImpactItem } from './analytics';
import type { AnnotationImpact, HealthRadarResult, WeekdayRhythmResult } from './insights';

export interface DigestInput {
  projectName: string;
  periodLabel: string;
  generatedDate: string;
  kpis: {
    totalCumulative: number;
    periodDownloads: number;
    periodGrowthPct: number | null;
    dailyAvg: number;
    totalStars: number;
    starsGrowth7d?: number;
    downloadsPerStar?: number | null;
    bestMarketRank: number | null;
    downloadMilestone?: MilestoneProjection;
  };
  channels: Array<{
    label: string;
    downloads: number;
    sharePct: number;
    growth7dPct: number | null;
  }>;
  releaseImpacts: ReleaseImpactItem[];
  annotationImpacts: AnnotationImpact[];
  weekdayRhythm: WeekdayRhythmResult;
  healthRadar: HealthRadarResult;
}

export function generateMarkdownDigest(input: DigestInput): string {
  const lines: string[] = [];
  lines.push(`# ${input.projectName} — ${input.periodLabel}增长复盘简报`);
  lines.push(`> 生成时间：${input.generatedDate}（UTC） · 由 PulseDeck 自动生成`);
  lines.push('');

  lines.push('## 核心指标总览');
  lines.push(`- **累计总下载 / 安装量**：${formatNumber(input.kpis.totalCumulative)}`);
  lines.push(
    `- **${input.periodLabel}增量**：+${formatNumber(input.kpis.periodDownloads)}（日均 ${formatNumber(input.kpis.dailyAvg)}，环比 ${formatPct(input.kpis.periodGrowthPct)}）`
  );
  lines.push(
    `- **GitHub Stars**：★ ${formatNumber(input.kpis.totalStars)}${
      input.kpis.starsGrowth7d ? `（7 日 ${input.kpis.starsGrowth7d > 0 ? '+' : ''}${input.kpis.starsGrowth7d}）` : ''
    }${input.kpis.downloadsPerStar ? ` · 转化比 ${formatCompactNumber(input.kpis.downloadsPerStar)} 下载/★` : ''}`
  );
  if (input.kpis.bestMarketRank !== null) {
    lines.push(`- **dsh-market 全站排名**：#${input.kpis.bestMarketRank}`);
  }
  lines.push(
    `- **综合健康度评分**：**${input.healthRadar.grade} 级（${input.healthRadar.overallScore}/100）**`
  );
  lines.push('');

  if (input.channels.length > 0) {
    lines.push('## 分发渠道构成');
    for (const c of input.channels) {
      lines.push(
        `- **${c.label}**：${formatNumber(c.downloads)}（占比 ${c.sharePct}%${
          c.growth7dPct !== null ? `，7 日 ${formatPct(c.growth7dPct)}` : ''
        }）`
      );
    }
    lines.push('');
  }

  if (input.releaseImpacts.length > 0 || input.annotationImpacts.length > 0) {
    lines.push('## 发版与推广事件归因');
    for (const r of input.releaseImpacts.slice(0, 3)) {
      lines.push(
        `- 发版 \`v${r.version.replace(/^v/i, '')}\` (${r.publishedDate})：发版前7日均值 ${formatNumber(r.before7dAvg)} → 发版后 ${formatNumber(r.after7dAvg)}/日（${formatPct(r.liftPct)}）`
      );
    }
    for (const a of input.annotationImpacts.slice(0, 3)) {
      lines.push(
        `- [${a.category}] **${a.title}** (${a.eventDate})：7 日均值 ${formatNumber(a.before7dAvg)} → ${formatNumber(a.after7dAvg)}/日（净增约 ${a.netIncremental7d >= 0 ? '+' : ''}${formatNumber(a.netIncremental7d)}）`
      );
    }
    lines.push('');
  }

  lines.push('## 节律洞察与里程碑预测');
  lines.push(`- **最佳发版节奏**：${input.weekdayRhythm.recommendation}`);
  if (input.kpis.downloadMilestone) {
    const m = input.kpis.downloadMilestone;
    lines.push(
      `- **下一里程碑**：${formatCompactNumber(m.target)} 下载（已完成 ${m.progressPct}%${
        m.etaDays !== null ? `，按近期流速预计 ${m.etaDays} 天后达成` : ''
      }）`
    );
  }

  return lines.join('\n');
}
