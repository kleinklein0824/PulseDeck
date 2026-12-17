'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { formatCompactNumber, formatPct } from '@/lib/format';

export interface ChannelItem {
  platform: string;
  label: string;
  color: string;
  downloads: number;
  cumulative: number;
  sharePct: number;
  growth7dPct: number | null;
}

export function ChannelBreakdownCard({ channels }: { channels: ChannelItem[] }) {
  const { resolvedTheme } = useTheme();
  const chartEl = useRef<HTMLDivElement>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    if (!chartEl.current) return;
    const chart = echarts.init(chartEl.current);
    instanceRef.current = chart;
    const obs = new ResizeObserver(() => chart.resize());
    obs.observe(chartEl.current);
    return () => {
      obs.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    const isDark = resolvedTheme !== 'light';

    chart.setOption({
      tooltip: {
        trigger: 'item',
        backgroundColor: isDark ? '#111113' : '#FFFFFF',
        borderColor: isDark ? '#27272A' : '#E4E4E7',
        textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
      },
      series: [
        {
          type: 'pie',
          radius: ['58%', '84%'],
          avoidLabelOverlap: false,
          label: { show: false },
          itemStyle: {
            borderColor: isDark ? '#111113' : '#FFFFFF',
            borderWidth: 2,
          },
          data: channels.map((c) => ({
            name: c.label,
            value: c.downloads,
            itemStyle: { color: c.color },
          })),
        },
      ],
    });
  }, [channels, resolvedTheme]);

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">渠道分布与增速对比</h3>
        <span className="text-[11px] font-mono text-[var(--fg-muted)]">已剔除目录重复源</span>
      </div>

      {channels.length === 0 ? (
        <div className="py-12 text-center text-xs text-[var(--fg-muted)]">暂无渠道分布数据</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
          <div className="sm:col-span-5 h-44" ref={chartEl} />
          <div className="sm:col-span-7 space-y-2.5">
            {channels.map((ch) => (
              <div key={ch.platform} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-2 font-medium">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ch.color }}
                    />
                    <span>{ch.label}</span>
                  </span>
                  <div className="flex items-center gap-2.5 font-mono tabular-nums">
                    <span>{formatCompactNumber(ch.downloads)}</span>
                    <span className="text-[var(--fg-muted)] w-11 text-right">
                      {ch.sharePct}%
                    </span>
                    <span
                      className={`w-14 text-right text-[11px] ${
                        ch.growth7dPct === null
                          ? 'text-[var(--fg-muted)]'
                          : ch.growth7dPct >= 0
                            ? 'text-emerald-500'
                            : 'text-red-500'
                      }`}
                    >
                      {ch.growth7dPct === null ? '—' : formatPct(ch.growth7dPct)}
                    </span>
                  </div>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{
                      width: `${Math.max(2, ch.sharePct)}%`,
                      backgroundColor: ch.color,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
