'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { CalendarDays } from 'lucide-react';
import { formatNumber } from '@/lib/format';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';

interface CalendarHeatmapProps {
  heatmap: {
    startDate: string;
    endDate: string;
    maxVal: number;
    data: Array<[string, number]>;
  };
}

export function CalendarHeatmapChart({ heatmap }: CalendarHeatmapProps) {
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
    if (!chart || heatmap.data.length === 0) return;

    const isDark = resolvedTheme !== 'light';
    const textColor = isDark ? '#A1A1AA' : '#52525B';
    const cellBg = tokens.surfaceMuted;
    const borderCol = tokens.bg;
    const maxV = Math.max(10, heatmap.maxVal);

    chart.setOption(
      {
        tooltip: {
          backgroundColor: tokens.surface,
          borderColor: tokens.border,
          textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
          formatter: (params: unknown) => {
            const p = params as { value?: [string, number] };
            const d = p.value?.[0] ?? '';
            const v = p.value?.[1] ?? 0;
            return `<div style="font-family:monospace;font-size:11px;"><strong>${d}</strong><br/>下载增量: ${formatNumber(v)}</div>`;
          },
        },
        visualMap: {
          min: 0,
          max: maxV,
          type: 'piecewise',
          orient: 'horizontal',
          right: 12,
          bottom: 0,
          textStyle: { color: textColor, fontSize: 10 },
          pieces: [
            { value: 0, color: cellBg, label: '0' },
            { gt: 0, lte: Math.max(1, Math.round(maxV * 0.2)), color: tokens.heatmapColors[0] },
            {
              gt: Math.max(1, Math.round(maxV * 0.2)),
              lte: Math.max(2, Math.round(maxV * 0.45)),
              color: tokens.heatmapColors[1],
            },
            {
              gt: Math.max(2, Math.round(maxV * 0.45)),
              lte: Math.max(3, Math.round(maxV * 0.75)),
              color: tokens.heatmapColors[2],
            },
            { gt: Math.max(3, Math.round(maxV * 0.75)), color: tokens.heatmapColors[3] },
          ],
        },
        calendar: {
          top: 26,
          left: 34,
          right: 14,
          bottom: 34,
          cellSize: ['auto', 14],
          range: [heatmap.startDate, heatmap.endDate],
          itemStyle: {
            borderWidth: 2,
            borderColor: borderCol,
          },
          splitLine: { show: false },
          yearLabel: { show: false },
          monthLabel: { color: textColor, fontSize: 10, nameMap: 'ZH' },
          dayLabel: { firstDay: 1, color: textColor, fontSize: 10, nameMap: ['日', '一', '二', '三', '四', '五', '六'] },
        },
        series: [
          {
            type: 'heatmap',
            coordinateSystem: 'calendar',
            data: heatmap.data,
          },
        ],
      },
      true
    );
  }, [heatmap, resolvedTheme, tokens]);

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-brand-text" />
            <span>365 天下载热度日历墙</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            类似 GitHub Contributions 的全年度下载脉冲热力图（{heatmap.startDate} ~ {heatmap.endDate}）
          </p>
        </div>
        <span className="text-xs font-mono text-[var(--fg-muted)]">
          单日峰值 {formatNumber(heatmap.maxVal)}
        </span>
      </div>
      <div className="overflow-x-auto">
        <div ref={elRef} className="min-w-[680px] w-full h-[190px]" />
      </div>
    </section>
  );
}
