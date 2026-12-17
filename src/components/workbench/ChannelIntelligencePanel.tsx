'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { ArrowDownRight, ArrowUpRight, Globe2, Lightbulb } from 'lucide-react';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import type { ChannelIntelligenceResult } from '@/lib/workbench-engine';

export function ChannelIntelligencePanel({
  data,
}: {
  data: ChannelIntelligenceResult;
}) {
  const { resolvedTheme } = useTheme();
  const { tokens } = useThemePalette();
  const chartEl = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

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
    if (!chart) return;
    const isDark = resolvedTheme !== 'light';
    const textColor = isDark ? '#A1A1AA' : '#52525B';
    const gridColor = tokens.border;

    if (data.hasMirrorComparison && data.mirrorShareTrend.length > 0) {
      chart.setOption(
        {
          tooltip: {
            trigger: 'axis',
            backgroundColor: tokens.surface,
            borderColor: gridColor,
            textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
          },
          legend: {
            bottom: 0,
            textStyle: { color: textColor, fontSize: 11 },
          },
          grid: { left: 12, right: 16, top: 20, bottom: 34, containLabel: true },
          xAxis: {
            type: 'category',
            data: data.mirrorShareTrend.map((p) => p.date),
            axisLine: { lineStyle: { color: gridColor } },
            axisLabel: { color: textColor, fontSize: 10, fontFamily: 'monospace' },
          },
          yAxis: [
            {
              type: 'value',
              splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
              axisLabel: {
                color: textColor,
                fontSize: 10,
                fontFamily: 'monospace',
                formatter: (v: number) => formatCompactNumber(v),
              },
            },
            {
              type: 'value',
              max: 100,
              splitLine: { show: false },
              axisLabel: {
                color: textColor,
                fontSize: 10,
                fontFamily: 'monospace',
                formatter: '{value}%',
              },
            },
          ],
          series: [
            {
              name: 'npm 海外官方',
              type: 'bar',
              stack: 'npmTotal',
              data: data.mirrorShareTrend.map((p) => p.npm),
              itemStyle: { color: '#E11D48' },
            },
            {
              name: 'npmmirror 国内镜像',
              type: 'bar',
              stack: 'npmTotal',
              data: data.mirrorShareTrend.map((p) => p.npmmirror),
              itemStyle: { color: tokens.brandSecondary },
            },
            {
              name: '国内镜像占比 (%)',
              type: 'line',
              yAxisIndex: 1,
              smooth: 0.25,
              showSymbol: false,
              data: data.mirrorShareTrend.map((p) => p.mirrorSharePct),
              itemStyle: { color: tokens.brand },
              lineStyle: { width: 2, color: tokens.brand },
            },
          ],
        },
        true
      );
    } else {
      chart.setOption(
        {
          tooltip: {
            trigger: 'axis',
            backgroundColor: tokens.surface,
            borderColor: gridColor,
            textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
          },
          grid: { left: 12, right: 16, top: 20, bottom: 26, containLabel: true },
          xAxis: {
            type: 'category',
            data: data.channelShifts.map((c) => c.label),
            axisLine: { lineStyle: { color: gridColor } },
            axisLabel: { color: textColor, fontSize: 11 },
          },
          yAxis: {
            type: 'value',
            splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
            axisLabel: {
              color: textColor,
              fontSize: 10,
              fontFamily: 'monospace',
              formatter: '{value}%',
            },
          },
          series: [
            {
              name: '近 7 日占比',
              type: 'bar',
              barWidth: '42%',
              data: data.channelShifts.map((c) => ({
                value: c.share7dPct,
                itemStyle: { color: c.color, borderRadius: [4, 4, 0, 0] },
              })),
            },
          ],
        },
        true
      );
    }
  }, [data, resolvedTheme, tokens]);

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-brand-text" />
            <span>国内外分布雷达、渠道迁徙与转化效率情报</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            对比 npm 海外与 npmmirror 中国区占比演变，追踪近 7 日渠道份额漂移、版本集中度与扩展留存黏性。
          </p>
        </div>

        {data.mirrorShare30dPct !== null && (
          <span className="px-2.5 py-1 rounded-md border border-brand-border bg-brand-soft text-brand-text font-mono text-xs shrink-0">
            30d 国内镜像占比 {data.mirrorShare30dPct}%
            {data.mirrorShareDeltaPct !== null &&
              ` (${data.mirrorShareDeltaPct >= 0 ? '+' : ''}${data.mirrorShareDeltaPct}%)`}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          <div ref={chartEl} className="w-full h-[260px]" />
        </div>

        <div className="lg:col-span-5 space-y-3 text-xs">
          {/* Efficiency metrics */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
              <div className="text-[10px] text-[var(--fg-muted)]">单 Star 下载转化</div>
              <div className="text-sm font-semibold font-mono mt-0.5">
                {data.efficiency.downloadsPerStar !== null
                  ? `${formatNumber(data.efficiency.downloadsPerStar)} / ★`
                  : '—'}
              </div>
            </div>

            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
              <div className="text-[10px] text-[var(--fg-muted)]">
                {data.efficiency.topVersion
                  ? `主流版本 v${data.efficiency.topVersion}`
                  : 'VS Code 更新/安装比'}
              </div>
              <div className="text-sm font-semibold font-mono mt-0.5">
                {data.efficiency.topVersionSharePct !== null
                  ? `${data.efficiency.topVersionSharePct}% 集中度`
                  : data.efficiency.vscodeStickinessRatio !== null
                    ? `${data.efficiency.vscodeStickinessRatio}x 黏性`
                    : '—'}
              </div>
            </div>
          </div>

          {/* Channel shift list */}
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-2">
            <div className="text-[11px] font-medium text-[var(--fg-muted)]">
              近 7 日 vs 前 23 日渠道份额漂移
            </div>
            {data.channelShifts.length === 0 ? (
              <p className="text-[11px] text-[var(--fg-muted)]">暂无渠道分布数据</p>
            ) : (
              <div className="space-y-1.5">
                {data.channelShifts.map((c) => (
                  <div
                    key={c.platform}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: c.color }}
                      />
                      <span className="font-medium">{c.label}</span>
                    </span>
                    <div className="flex items-center gap-2 font-mono">
                      <span>{c.share7dPct}%</span>
                      <span
                        className={`inline-flex items-center ${
                          c.shiftPct > 0
                            ? 'text-emerald-500'
                            : c.shiftPct < 0
                              ? 'text-red-500'
                              : 'text-[var(--fg-muted)]'
                        }`}
                      >
                        {c.shiftPct > 0 ? (
                          <ArrowUpRight className="h-3 w-3" />
                        ) : c.shiftPct < 0 ? (
                          <ArrowDownRight className="h-3 w-3" />
                        ) : null}
                        {c.shiftPct > 0 ? `+${c.shiftPct}%` : `${c.shiftPct}%`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Operational Insights */}
          <div className="rounded-md border border-brand-border bg-brand-soft/45 p-3 space-y-1.5">
            <div className="text-[11px] font-semibold text-brand-text flex items-center gap-1.5">
              <Lightbulb className="h-3.5 w-3.5" />
              <span>自动研判建议</span>
            </div>
            {data.insights.map((tip, idx) => (
              <p key={idx} className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
                • {tip}
              </p>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
