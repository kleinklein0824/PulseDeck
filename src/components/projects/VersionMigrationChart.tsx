'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';

interface VersionMigrationChartProps {
  breakdown: {
    dates: string[];
    versions: string[];
    series: Array<{ version: string; values: number[] }>;
  };
}

const PALETTE = ['#10B981', '#0EA5E9', '#8B5CF6', '#F59E0B', '#E11D48', '#6366F1'];

export function VersionMigrationChart({ breakdown }: VersionMigrationChartProps) {
  const { resolvedTheme } = useTheme();
  const elRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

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
    if (!chart || breakdown.dates.length === 0) return;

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
        legend: {
          bottom: 0,
          textStyle: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        grid: { left: 12, right: 16, top: 16, bottom: 36, containLabel: true },
        xAxis: {
          type: 'category',
          data: breakdown.dates,
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        series: breakdown.series.map((s, idx) => ({
          name: `v${s.version}`,
          type: 'bar',
          stack: 'versions',
          data: s.values,
          itemStyle: { color: PALETTE[idx % PALETTE.length] },
        })),
      },
      true
    );
  }, [breakdown, resolvedTheme]);

  if (breakdown.dates.length === 0 || breakdown.series.length === 0) {
    return null;
  }

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">npmmirror 分版本升级迁移曲线</h3>
          <p className="text-xs text-[var(--fg-muted)]">
            展示中国区镜像站 Top 6 活跃版本的每日下载切换趋势
          </p>
        </div>
        <span className="text-[11px] font-mono text-[var(--fg-muted)]">
          {breakdown.versions.length} 个活跃版本
        </span>
      </div>
      <div ref={elRef} className="w-full h-64" />
    </section>
  );
}
