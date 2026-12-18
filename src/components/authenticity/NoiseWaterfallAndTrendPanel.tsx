'use client';

import React, { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { Activity, Layers } from 'lucide-react';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import type { AuthenticityReport } from '@/lib/authenticity';

export function NoiseWaterfallAndTrendPanel({ report }: { report: AuthenticityReport }) {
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
    const seriesData = report.dailySeries;

    chart.setOption(
      {
        tooltip: {
          trigger: 'axis',
          backgroundColor: tokens.surface,
          borderColor: gridColor,
          textStyle: { color: isDark ? '#FAFAFA' : '#09090B', fontSize: 12 },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [];
            const idx = (list[0] as { dataIndex?: number } | undefined)?.dataIndex ?? -1;
            const d = seriesData[idx];
            if (!d) return '';
            const relTag =
              d.releaseVersions.length > 0
                ? `<div style="color:${tokens.brand};font-size:11px;margin-bottom:4px;">发版日：${d.releaseVersions.map((v) => `v${v}`).join(', ')}</div>`
                : d.isReleaseWindow
                  ? `<div style="color:${tokens.brand};font-size:11px;margin-bottom:4px;">发版观察窗口 (+1d)</div>`
                  : '';
            return `
              <div style="min-width:210px;font-family:monospace;font-size:11px;line-height:1.6;">
                <div style="font-weight:700;margin-bottom:2px;">${d.date}</div>
                ${relTag}
                <div>平台原始总计：<b>${formatNumber(d.rawTotal)}</b></div>
                <div style="color:#10B981;">估算实在下载：<b>${formatNumber(d.estimatedReal)}</b>（高信噪比净量 ${formatNumber(d.highSignalNet)}）</div>
                <div style="border-top:1px dashed ${gridColor};margin:4px 0;padding-top:4px;color:${textColor};">
                  <div>− npm 常态底噪：${formatNumber(d.npmBotFloor)}</div>
                  <div>− 发版孤立尖峰：${formatNumber(d.releaseBotSpike)}</div>
                  <div>− 作者自测扣减：${formatNumber(d.authorDeducted)}</div>
                </div>
              </div>
            `;
          },
        },
        legend: {
          bottom: 0,
          textStyle: { color: textColor, fontSize: 11 },
        },
        grid: { left: 12, right: 16, top: 20, bottom: 36, containLabel: true },
        xAxis: {
          type: 'category',
          data: seriesData.map((d) => d.date),
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 10, fontFamily: 'monospace' },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: {
            color: textColor,
            fontSize: 10,
            fontFamily: 'monospace',
            formatter: (v: number) => formatCompactNumber(v),
          },
        },
        series: [
          {
            name: 'npm 常态底噪',
            type: 'bar',
            stack: 'noise',
            data: seriesData.map((d) => d.npmBotFloor),
            itemStyle: { color: 'rgba(244, 63, 94, 0.28)' },
          },
          {
            name: '发版孤立尖峰',
            type: 'bar',
            stack: 'noise',
            data: seriesData.map((d) => d.releaseBotSpike),
            itemStyle: { color: 'rgba(245, 158, 11, 0.45)' },
          },
          {
            name: '作者自测扣减',
            type: 'bar',
            stack: 'noise',
            data: seriesData.map((d) => d.authorDeducted),
            itemStyle: { color: 'rgba(139, 92, 246, 0.45)' },
          },
          {
            name: '平台原始总计',
            type: 'line',
            smooth: 0.2,
            showSymbol: false,
            data: seriesData.map((d) => d.rawTotal),
            lineStyle: { width: 1.5, type: 'dashed', color: textColor },
            itemStyle: { color: textColor },
          },
          {
            name: '估算实在下载',
            type: 'line',
            smooth: 0.25,
            showSymbol: false,
            data: seriesData.map((d) => d.estimatedReal),
            lineStyle: { width: 2.5, color: tokens.brand },
            itemStyle: { color: tokens.brand },
            areaStyle: {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: tokens.brandSoft },
                { offset: 1, color: 'rgba(0,0,0,0)' },
              ]),
            },
          },
        ],
      },
      true
    );
  }, [report.dailySeries, resolvedTheme, tokens]);

  const { summary, dimensions } = report;
  const maxBase = Math.max(1, summary.rawTotal);

  const waterfallSteps = [
    {
      label: '平台原始总计',
      value: summary.rawTotal,
      sign: '',
      color: 'bg-zinc-400 dark:bg-zinc-500',
      textColor: 'text-[var(--fg)]',
      pct: 100,
      hint: `全部 ${summary.daysCount} 个统计日汇总`,
    },
    {
      label: '− npm 常态爬虫/镜像底噪',
      value: summary.totalNpmBotFloor,
      sign: '−',
      color: 'bg-rose-500/80',
      textColor: 'text-rose-500',
      pct: Math.round((summary.totalNpmBotFloor / maxBase) * 100),
      hint: `基于 ${summary.quietDaysCount} 个静默日分位数基线（带热门包上限保护）`,
    },
    {
      label: '− 发版窗口孤立机器尖峰',
      value: summary.totalReleaseBotSpike,
      sign: '−',
      color: 'bg-amber-500/80',
      textColor: 'text-amber-500',
      pct: Math.round((summary.totalReleaseBotSpike / maxBase) * 100),
      hint: `统计期内识别 ${summary.releaseEventsCount} 个发版日，跨渠道共振增长均完整保留`,
    },
    {
      label: '− 作者维护与自测扣减',
      value: summary.totalAuthorDeducted,
      sign: '−',
      color: 'bg-violet-500/80',
      textColor: 'text-violet-400',
      pct: Math.round((summary.totalAuthorDeducted / maxBase) * 100),
      hint: '发版默认测试扣减 + 手动登记的单日自测/CI 记录',
    },
    {
      label: '= 估算实在终端下载',
      value: summary.estimatedReal,
      sign: '=',
      color: 'bg-emerald-500',
      textColor: 'text-emerald-500',
      pct: Math.round((summary.estimatedReal / maxBase) * 100),
      hint: `其中高信噪比渠道净量 ${formatNumber(summary.highSignalNet)} 次 + npm 去噪净量 ${formatNumber(summary.npmNetTotal)} 次`,
    },
  ];

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Activity className="h-4 w-4 text-brand-text" />
            <span>原始下载 vs 去噪实在曲线与水分拆解</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            当前策略：<strong className="text-[var(--fg)]">{report.presetSpec.label}</strong> —{' '}
            {report.presetSpec.description}
          </p>
        </div>
        <span className="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--bg)] font-mono text-[11px] text-[var(--fg-muted)] shrink-0">
          去噪保留率 {Math.max(0, Number((100 - summary.noisePct).toFixed(1)))}%
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Dual-track chart */}
        <div className="lg:col-span-7">
          {report.dailySeries.length === 0 ? (
            <div className="h-[290px] rounded-md border border-dashed border-[var(--border)] flex items-center justify-center text-xs text-[var(--fg-muted)]">
              当前筛选项目与时间区间内暂无每日下载数据
            </div>
          ) : (
            <div ref={chartEl} className="w-full h-[290px]" />
          )}
        </div>

        {/* Waterfall & 4D score breakdown */}
        <div className="lg:col-span-5 space-y-3">
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-2.5">
            <div className="text-xs font-semibold flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-brand-text" />
              <span>下载水分拆解瀑布（Waterfall）</span>
            </div>

            <div className="space-y-2">
              {waterfallSteps.map((step) => (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-[var(--fg-muted)] truncate">{step.label}</span>
                    <span className={`font-mono font-semibold shrink-0 ${step.textColor}`}>
                      {step.sign === '−' ? '−' : ''}
                      {formatNumber(step.value)}
                      <span className="text-[10px] text-[var(--fg-muted)] font-normal ml-1">
                        ({step.pct}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${step.color}`}
                      style={{ width: `${Math.max(step.value > 0 ? 2 : 0, Math.min(100, step.pct))}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-[var(--fg-muted)]">{step.hint}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-2">
            <div className="text-xs font-semibold">四维信噪比诊断明细</div>
            <div className="space-y-1.5">
              {dimensions.map((d) => (
                <div key={d.key} className="text-[11px]">
                  <div className="flex items-center justify-between font-medium">
                    <span>{d.label}</span>
                    <span className="font-mono text-brand-text">
                      {d.score} / {d.maxScore}
                    </span>
                  </div>
                  <div className="text-[10px] text-[var(--fg-muted)] leading-snug">
                    {d.detail}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
