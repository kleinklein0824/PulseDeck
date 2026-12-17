'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { GitFork, KeyRound, Loader2, RefreshCw, Star } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import { formatCompactNumber, formatNumber } from '@/lib/format';

interface StarHistoryPayload {
  dates: string[];
  totalStars: number[];
  repos: Array<{
    repoSlug: string;
    stars: number;
    forks: number | null;
    watchers: number | null;
    openIssues: number | null;
    source: string;
    growth7d: number;
    series: number[];
  }>;
}

export function StarHistoryChart({
  projectId,
  totalDownloads,
}: {
  projectId: string;
  totalDownloads?: number;
}) {
  const { resolvedTheme } = useTheme();
  const { authenticated, setLoginModalOpen } = useAdminAuth();
  const queryClient = useQueryClient();
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const starQuery = useQuery<StarHistoryPayload>({
    queryKey: ['star-history', projectId],
    queryFn: async () => {
      const res = await fetch(`/api/stars?projectId=${encodeURIComponent(projectId)}`);
      if (!res.ok) throw new Error('Failed to load star history');
      return res.json();
    },
  });

  useEffect(() => {
    if (!elRef.current) return;
    const chart = echarts.init(elRef.current);
    chartRef.current = chart;
    const obs = new ResizeObserver(() => chart.resize());
    obs.observe(elRef.current);
    return () => {
      obs.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const data = starQuery.data;
    if (!chart || !data || data.dates.length === 0) return;

    const isDark = resolvedTheme !== 'light';
    const textColor = isDark ? '#A1A1AA' : '#52525B';
    const gridColor = isDark ? '#27272A' : '#E4E4E7';

    chart.setOption(
      {
        tooltip: {
          trigger: 'axis',
          backgroundColor: isDark ? '#111113' : '#FFFFFF',
          borderColor: gridColor,
          textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
        },
        grid: { left: 12, right: 16, top: 18, bottom: 24, containLabel: true },
        xAxis: {
          type: 'category',
          data: data.dates,
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: {
            color: textColor,
            fontSize: 11,
            fontFamily: 'monospace',
            formatter: (v: number) => formatCompactNumber(v),
          },
        },
        series: [
          {
            name: 'GitHub Stars',
            type: 'line',
            smooth: 0.25,
            showSymbol: true,
            symbolSize: data.dates.length <= 2 ? 9 : 5,
            data: data.totalStars,
            itemStyle: { color: '#F59E0B' },
            lineStyle: { width: 2.5, color: '#F59E0B' },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: 'rgba(245, 158, 11, 0.28)' },
                { offset: 1, color: 'rgba(245, 158, 11, 0.02)' },
              ]),
            },
          },
        ],
      },
      true
    );
  }, [starQuery.data, resolvedTheme]);

  async function handleRefreshStars() {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    setRefreshing(true);
    try {
      await fetch('/api/stars', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId }),
      });
      await queryClient.invalidateQueries({ queryKey: ['star-history', projectId] });
      await queryClient.invalidateQueries({ queryKey: ['overview'] });
    } finally {
      setRefreshing(false);
    }
  }

  const repo = starQuery.data?.repos?.[0];
  const dlPerStar =
    repo && repo.stars > 0 && totalDownloads !== undefined
      ? Math.round(totalDownloads / repo.stars)
      : null;

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Star className="h-4 w-4 text-amber-500" />
            <span>GitHub Star 历史增长曲线与转化效率</span>
          </h3>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            融合 GitHub Stargazers 时间戳采样与每日实时 API 校验（优先使用 `github_api` 权威数据）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {repo && (
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
              <span className="px-2 py-1 rounded border border-amber-500/30 bg-amber-500/10 text-amber-500">
                ★ {formatNumber(repo.stars)}
              </span>
              {repo.forks !== null && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)]">
                  <GitFork className="h-3 w-3" />
                  {formatNumber(repo.forks)}
                </span>
              )}
              {dlPerStar !== null && (
                <span className="px-2 py-1 rounded border border-[var(--border)] bg-[var(--bg)]">
                  转化比 {formatCompactNumber(dlPerStar)} 下载/★
                </span>
              )}
            </div>
          )}

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshStars()}
            className="h-7 px-2.5 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {refreshing ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            <span>刷新 Star</span>
          </button>
        </div>
      </div>

      {starQuery.data && starQuery.data.dates.length === 1 && (
        <div className="rounded-md border border-amber-500/25 bg-amber-500/5 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--fg-muted)]">
            已锚定 GitHub API 实时精确 Star（★ {formatNumber(repo?.stars ?? 0)}）。GitHub 历史 Stargazers 接口需认证，配置只读 Token 后可一键回溯历史曲线，同时每日定时同步将自动累积日增长快照。
          </span>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1 text-amber-500 hover:underline font-medium shrink-0"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>去配置 Token</span>
          </Link>
        </div>
      )}

      <div className="relative h-64 w-full">
        {starQuery.isLoading && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-[var(--fg-muted)]">
            正在加载 Star 历史曲线...
          </div>
        )}
        {!starQuery.isLoading && (!starQuery.data || starQuery.data.dates.length === 0) && (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-[var(--fg-muted)]">
            暂无 Star 快照数据，请点击右上角「刷新 Star」拉取真实 Stargazers 曲线。
          </div>
        )}
        <div ref={elRef} className="w-full h-full" />
      </div>
    </section>
  );
}
