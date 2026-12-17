'use client';

import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Download,
  Star,
  TrendingUp,
} from 'lucide-react';
import type { RecentDeltaBadge } from '@/components/live/LiveMonitorProvider';
import type { CurrentLiveSummary } from '@/lib/live-monitor-types';
import { formatCompactNumber, formatNumber, formatPct } from '@/lib/format';

interface KpiGridProps {
  kpis: {
    totalCumulative: number;
    periodDownloads: number;
    periodGrowthPct: number | null;
    latestDayDownloads: number;
    latestDayDate?: string;
    last7dDownloads: number;
    last7dGrowthPct: number | null;
    last30dDownloads: number;
    dailyAvg: number;
    bestMarketRank: number | null;
    totalStars: number;
    starsGrowth7d?: number;
    starsSource?: 'github_api' | 'dsh_catalog' | 'none';
    downloadsPerStar?: number | null;
    avgRating: number | null;
    totalRatingCount: number;
  };
  rangeDays: number;
  liveSummary?: CurrentLiveSummary | null;
  recentDelta?: RecentDeltaBadge | null;
}

function GrowthBadge({ pct }: { pct: number | null }) {
  if (pct === null) {
    return <span className="text-[11px] font-mono text-[var(--fg-muted)]">基线对比暂无</span>;
  }
  const positive = pct >= 0;
  return (
    <span
      className={`inline-flex items-center gap-0.5 text-[11px] font-mono font-medium ${
        positive ? 'text-emerald-500' : 'text-red-500'
      }`}
    >
      {positive ? (
        <ArrowUpRight className="h-3.5 w-3.5" />
      ) : (
        <ArrowDownRight className="h-3.5 w-3.5" />
      )}
      <span>{formatPct(pct)} 环比</span>
    </span>
  );
}

export function KpiGrid({ kpis, rangeDays, liveSummary, recentDelta }: KpiGridProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!recentDelta) return;
    const id = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [recentDelta]);

  const showLiveDelta = Boolean(
    recentDelta &&
      recentDelta.downloads > 0 &&
      nowMs - recentDelta.timestamp < 10 * 60 * 1000
  );
  const todayIntraday = liveSummary?.todayDownloads ?? 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {/* Card 1: Total Cumulative */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>累计总下载 / 安装量</span>
          <Download className="h-3.5 w-3.5" />
        </div>
        <div className="text-2xl font-semibold font-mono tabular-nums tracking-tight flex items-baseline gap-2 flex-wrap">
          <span>{formatNumber(kpis.totalCumulative)}</span>
          {showLiveDelta && recentDelta && (
            <span className="text-[11px] font-mono font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 border border-emerald-500/30">
              +{formatNumber(recentDelta.downloads)} 刚刚
            </span>
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
          <span>
            所选 {rangeDays} 日增量 {formatCompactNumber(kpis.periodDownloads)}
          </span>
          <GrowthBadge pct={kpis.periodGrowthPct} />
        </div>
      </div>

      {/* Card 2: Latest Completed Day */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>
            最新完整日增量 ({kpis.latestDayDate ?? 'UTC'})
          </span>
          <Activity className="h-3.5 w-3.5" />
        </div>
        <div className="text-2xl font-semibold font-mono tabular-nums tracking-tight">
          +{formatNumber(kpis.latestDayDownloads)}
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
          <span className="font-mono">区间日均 {formatNumber(kpis.dailyAvg)} / 天</span>
          <span className="text-emerald-500 font-mono">
            {todayIntraday > 0 ? `今日实时 +${formatNumber(todayIntraday)}` : '已去重对齐'}
          </span>
        </div>
      </div>

      {/* Card 3: 7d / 30d */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>近 7 日 / 近 30 日增量</span>
          <TrendingUp className="h-3.5 w-3.5" />
        </div>
        <div className="text-2xl font-semibold font-mono tabular-nums tracking-tight">
          {formatCompactNumber(kpis.last7dDownloads)}
          <span className="text-sm font-normal text-[var(--fg-muted)]">
            {' '}
            / {formatCompactNumber(kpis.last30dDownloads)}
          </span>
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)]">
          <span>近 7 日周环比</span>
          <GrowthBadge pct={kpis.last7dGrowthPct} />
        </div>
      </div>

      {/* Card 4: Authoritative Stars & Market Rank */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>GitHub Stars 与生态排名</span>
          <Star className="h-3.5 w-3.5" />
        </div>
        <div className="text-2xl font-semibold font-mono tabular-nums tracking-tight flex items-baseline gap-2.5">
          <span>★ {formatNumber(kpis.totalStars)}</span>
          {kpis.starsGrowth7d !== undefined && kpis.starsGrowth7d !== 0 && (
            <span
              className={`text-xs font-medium ${
                kpis.starsGrowth7d > 0 ? 'text-emerald-500' : 'text-red-500'
              }`}
            >
              {kpis.starsGrowth7d > 0 ? `+${kpis.starsGrowth7d}` : kpis.starsGrowth7d} (7d)
            </span>
          )}
        </div>
        <div className="flex items-center justify-between text-[11px] text-[var(--fg-muted)] font-mono">
          <span>
            {kpis.bestMarketRank !== null
              ? `DSH #${kpis.bestMarketRank}`
              : kpis.avgRating !== null
                ? `${kpis.avgRating}★ (${formatCompactNumber(kpis.totalRatingCount)})`
                : '—'}
            {kpis.downloadsPerStar !== null ? ` · ${formatCompactNumber(kpis.downloadsPerStar)}/★` : ''}
          </span>
          <span
            className={
              kpis.starsSource === 'github_api' ? 'text-emerald-500' : 'text-[var(--fg-muted)]'
            }
          >
            {kpis.starsSource === 'github_api'
              ? 'API 精确'
              : kpis.starsSource === 'dsh_catalog'
                ? '目录快照'
                : '未关联'}
          </span>
        </div>
      </div>
    </div>
  );
}
