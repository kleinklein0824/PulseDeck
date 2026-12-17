'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { Clock } from 'lucide-react';
import { formatNumber } from '@/lib/format';
import type { WeekdayRhythmResult } from '@/lib/insights';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';

export function WeekdayRhythmChart({ rhythm }: { rhythm: WeekdayRhythmResult }) {
  const { resolvedTheme } = useTheme();
  const { tokens } = useThemePalette();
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
    if (!chart) return;
    const isDark = resolvedTheme !== 'light';
    const textColor = isDark ? '#A1A1AA' : '#52525B';
    const gridColor = tokens.border;

    chart.setOption(
      {
        tooltip: {
          trigger: 'axis',
          backgroundColor: tokens.surface,
          borderColor: gridColor,
          textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
        },
        grid: { left: 12, right: 14, top: 18, bottom: 24, containLabel: true },
        xAxis: {
          type: 'category',
          data: rhythm.days.map((d) => d.label),
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 11 },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
        },
        series: [
          {
            name: '日均下载量',
            type: 'bar',
            barWidth: '52%',
            data: rhythm.days.map((d) => ({
              value: d.avgDownloads,
              itemStyle: {
                color:
                  rhythm.bestDay?.dayIndex === d.dayIndex
                    ? tokens.brand
                    : d.isWeekend
                      ? '#6366F1'
                      : tokens.brandSecondary,
                borderRadius: [4, 4, 0, 0],
              },
            })),
          },
        ],
      },
      true
    );
  }, [rhythm, resolvedTheme, tokens]);

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Clock className="h-4 w-4 text-sky-500" />
            <span>周内流量节律与最佳发版日分析</span>
          </h3>
          <p className="text-xs text-[var(--fg-muted)]">统计周一至周日日均下载分布，识别开发者周期</p>
        </div>
        {rhythm.bestDay && (
          <span className="px-2 py-1 rounded border border-brand-border bg-brand-soft text-brand-text font-mono text-[11px]">
            峰值 {rhythm.bestDay.label} ({formatNumber(rhythm.bestDay.avgDownloads)}/日)
          </span>
        )}
      </div>

      <div ref={elRef} className="w-full h-56" />

      <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--fg-muted)] leading-relaxed">
        {rhythm.recommendation}
      </div>
    </section>
  );
}
