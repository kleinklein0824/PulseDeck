'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { Radar } from 'lucide-react';
import type { HealthRadarResult } from '@/lib/insights';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';

export function HealthRadarChart({ radar }: { radar: HealthRadarResult }) {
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
    const lineCol = tokens.border;

    chart.setOption(
      {
        tooltip: {
          backgroundColor: tokens.surface,
          borderColor: lineCol,
          textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
        },
        radar: {
          radius: '66%',
          indicator: radar.axes.map((a) => ({ name: a.label, max: 100 })),
          axisName: { color: textColor, fontSize: 11 },
          splitLine: { lineStyle: { color: lineCol } },
          splitArea: { show: false },
          axisLine: { lineStyle: { color: lineCol } },
        },
        series: [
          {
            type: 'radar',
            data: [
              {
                value: radar.axes.map((a) => a.score),
                name: '项目健康度',
                symbol: 'circle',
                symbolSize: 5,
                itemStyle: { color: tokens.brand },
                lineStyle: { color: tokens.brand, width: 2 },
                areaStyle: { color: tokens.brandSoft },
              },
            ],
          },
        ],
      },
      true
    );
  }, [radar, resolvedTheme, tokens]);

  const gradeBadge =
    radar.grade === 'S'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
      : radar.grade === 'A'
        ? 'border-sky-500/40 bg-sky-500/15 text-sky-500'
        : 'border-amber-500/40 bg-amber-500/15 text-amber-500';

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <Radar className="h-4 w-4 text-brand-text" />
            <span>六维项目健康度雷达</span>
          </h3>
          <p className="text-xs text-[var(--fg-muted)]">综合评估体量、动能、声誉、迭代、渠道与采集健康</p>
        </div>
        <span className={`px-2.5 py-1 rounded-md border font-mono text-xs font-semibold ${gradeBadge}`}>
          {radar.grade} 级 · {radar.overallScore}/100
        </span>
      </div>

      <div ref={elRef} className="w-full h-56" />

      <div className="space-y-1.5 pt-2 border-t border-[var(--border)]">
        {radar.tips.map((tip, idx) => (
          <p key={idx} className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
            • {tip}
          </p>
        ))}
      </div>
    </section>
  );
}
