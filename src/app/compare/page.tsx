'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { GitCompare } from 'lucide-react';
import { formatNumber } from '@/lib/format';
import type { TimeseriesPayload } from '@/components/dashboard/MainTrendChart';

interface TargetItem {
  id: string;
  platform: string;
  identifier: string;
  displayName: string;
  countsTowardTotal: boolean;
  latestCumulative: number;
}

function utcDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export default function ComparePage() {
  const { resolvedTheme } = useTheme();
  const chartEl = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const [days, setDays] = useState(30);
  const [normalizeIndex, setNormalizeIndex] = useState(false);

  const targetsQuery = useQuery<{ targets: TargetItem[] }>({
    queryKey: ['all-targets-compare'],
    queryFn: async () => {
      const res = await fetch('/api/targets');
      if (!res.ok) throw new Error('Failed to load targets');
      return res.json();
    },
  });

  const countableTargets = useMemo(
    () => (targetsQuery.data?.targets ?? []).filter((t) => t.countsTowardTotal),
    [targetsQuery.data]
  );

  const effectiveSelectedIds = useMemo(
    () => selectedIds ?? countableTargets.slice(0, 3).map((t) => t.id),
    [selectedIds, countableTargets]
  );

  const tsQuery = useQuery<TimeseriesPayload>({
    queryKey: ['compare-ts', effectiveSelectedIds.join(','), days],
    enabled: effectiveSelectedIds.length > 0,
    queryFn: async () => {
      const sp = new URLSearchParams({
        targetIds: effectiveSelectedIds.join(','),
        from: utcDaysAgo(days - 1),
        to: utcDaysAgo(0),
        granularity: 'day',
        mode: 'daily',
        groupBy: 'target',
      });
      const res = await fetch(`/api/timeseries?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load comparison');
      return res.json();
    },
  });

  useEffect(() => {
    if (!chartEl.current) return;
    const chart = echarts.init(chartEl.current);
    chartRef.current = chart;
    const obs = new ResizeObserver(() => chart.resize());
    obs.observe(chartEl.current);
    return () => {
      obs.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    const data = tsQuery.data;
    if (!chart || !data) return;

    const isDark = resolvedTheme !== 'light';
    const textColor = isDark ? '#A1A1AA' : '#52525B';
    const gridColor = isDark ? '#27272A' : '#E4E4E7';

    const seriesOption = data.series.map((s) => {
      let vals = s.values;
      if (normalizeIndex) {
        const base = vals.find((v) => v > 0) ?? 1;
        vals = vals.map((v) => Number(((v / base) * 100).toFixed(1)));
      }
      return {
        name: s.label,
        type: 'line' as const,
        smooth: 0.25,
        showSymbol: false,
        data: vals,
        itemStyle: { color: s.color },
        lineStyle: { width: 2, color: s.color },
      };
    });

    chart.setOption(
      {
        tooltip: {
          trigger: 'axis',
          backgroundColor: isDark ? '#111113' : '#FFFFFF',
          borderColor: gridColor,
          textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
        },
        legend: {
          bottom: 0,
          textStyle: { color: textColor, fontSize: 11 },
        },
        grid: { left: 12, right: 16, top: 36, bottom: 36, containLabel: true },
        xAxis: {
          type: 'category',
          data: data.dates,
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        yAxis: {
          type: 'value',
          name: normalizeIndex ? 'Index (Base=100)' : 'Daily Downloads',
          nameTextStyle: { color: textColor, fontSize: 10 },
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        series: seriesOption,
      },
      true
    );
  }, [tsQuery.data, resolvedTheme, normalizeIndex]);

  function toggleTarget(id: string) {
    setSelectedIds((prev) => {
      const current = prev ?? countableTargets.slice(0, 3).map((t) => t.id);
      if (current.includes(id)) {
        return current.filter((x) => x !== id);
      }
      if (current.length >= 6) return current;
      return [...current, id];
    });
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-brand-text" />
            <span>多目标同图对比模式</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            选择 1–6 个渠道或包名叠加趋势，支持切换「绝对值」与「归一化增长指数 (Index=100)」。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {[7, 30, 90, 180].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  days === d ? 'bg-[var(--surface-muted)] font-medium' : 'text-[var(--fg-muted)]'
                }`}
              >
                {d}天
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setNormalizeIndex((v) => !v)}
            className={`px-3 py-1.5 rounded-md border cursor-pointer ${
              normalizeIndex
                ? 'border-brand-border bg-brand-soft text-brand-text'
                : 'border-[var(--border)] text-[var(--fg-muted)]'
            }`}
          >
            {normalizeIndex ? '归一化 Index=100' : '绝对日下载量'}
          </button>
        </div>
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          {countableTargets.map((t) => {
            const active = effectiveSelectedIds.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleTarget(t.id)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs border transition-colors cursor-pointer ${
                  active
                    ? 'border-brand-border bg-brand-soft text-[var(--fg)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <span className="font-medium">{t.displayName}</span>
                <span className="font-mono text-[10px] opacity-75">
                  {formatNumber(t.latestCumulative)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="h-[380px] w-full relative">
          {effectiveSelectedIds.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-xs text-[var(--fg-muted)]">
              请至少勾选 1 个监控目标进行对比
            </div>
          )}
          <div ref={chartEl} className="w-full h-full" />
        </div>
      </div>
    </div>
  );
}
