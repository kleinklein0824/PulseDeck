'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import {
  AreaChart,
  BarChart3,
  Bookmark,
  Download,
  GitCompare,
  LineChart,
  Sparkles,
  Tag,
  TrendingUp,
} from 'lucide-react';
import { formatNumber } from '@/lib/format';
import type { ForecastSeries, VscodeMode } from '@/lib/analytics';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';

export interface TimeseriesSeries {
  key: string;
  label: string;
  color: string;
  values: number[];
  interpolated: boolean[];
  anomalies: Array<string | null>;
}

export interface TimeseriesRelease {
  version: string;
  tagName: string | null;
  publishedDate: string;
  rawDate: string;
  platform: string;
  releaseUrl: string | null;
}

export interface TimeseriesAnnotation {
  id: string;
  eventDate: string;
  bucketDate: string;
  category: string;
  title: string;
  url: string | null;
}

export interface TimeseriesPayload {
  dates: string[];
  series: TimeseriesSeries[];
  total: number[];
  ma7: Array<number | null>;
  forecast?: ForecastSeries;
  releases: TimeseriesRelease[];
  annotations?: TimeseriesAnnotation[];
}

interface MainTrendChartProps {
  data: TimeseriesPayload | undefined;
  loading: boolean;
  mode: 'daily' | 'cumulative';
  onModeChange: (m: 'daily' | 'cumulative') => void;
  vscodeMode: VscodeMode;
  onVscodeModeChange: (m: VscodeMode) => void;
  hasVscodeTarget: boolean;
  exportUrlBase: string;
}

type ChartStyle = 'area' | 'line' | 'bar';

export function MainTrendChart({
  data,
  loading,
  mode,
  onModeChange,
  vscodeMode,
  onVscodeModeChange,
  hasVscodeTarget,
  exportUrlBase,
}: MainTrendChartProps) {
  const { resolvedTheme } = useTheme();
  const { tokens } = useThemePalette();
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const [chartStyle, setChartStyle] = useState<ChartStyle>('area');
  const [showMa7, setShowMa7] = useState(true);
  const [showForecast, setShowForecast] = useState(true);
  const [showReleases, setShowReleases] = useState(true);
  const [showAnnotations, setShowAnnotations] = useState(true);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = echarts.init(el);
    chartRef.current = chart;

    const observer = new ResizeObserver(() => {
      chart.resize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !data) return;

    const isDark = resolvedTheme !== 'light';
    const textColor = tokens.fgMuted;
    const gridColor = tokens.border;
    const tooltipBg = tokens.surface;
    const tooltipBorder = tokens.border;
    const fgColor = tokens.fg;

    const releaseByDate = new Map<string, TimeseriesRelease[]>();
    for (const rel of data.releases) {
      const arr = releaseByDate.get(rel.publishedDate) ?? [];
      arr.push(rel);
      releaseByDate.set(rel.publishedDate, arr);
    }

    const annotationByDate = new Map<string, TimeseriesAnnotation[]>();
    for (const ann of data.annotations ?? []) {
      const arr = annotationByDate.get(ann.bucketDate) ?? [];
      arr.push(ann);
      annotationByDate.set(ann.bucketDate, arr);
    }

    const releaseMarkLines =
      showReleases && data.releases.length > 0
        ? data.releases
            .filter((r) => data.dates.includes(r.publishedDate))
            .map((r) => ({
              xAxis: r.publishedDate,
              label: {
                formatter: `v${r.version.replace(/^v/i, '')}`,
                position: 'insideEndTop' as const,
                color: tokens.fg,
                backgroundColor: tokens.surfaceMuted,
                borderColor: tokens.border,
                borderWidth: 1,
                borderRadius: 4,
                padding: [2, 6],
                fontSize: 10,
                fontFamily: 'monospace',
              },
              lineStyle: {
                color: isDark ? 'rgba(161, 161, 170, 0.35)' : 'rgba(82, 82, 91, 0.35)',
                type: 'dashed' as const,
                width: 1,
              },
            }))
        : [];

    const annotationMarkLines =
      showAnnotations && (data.annotations?.length ?? 0) > 0
        ? (data.annotations ?? [])
            .filter((a) => data.dates.includes(a.bucketDate))
            .map((a) => ({
              xAxis: a.bucketDate,
              label: {
                formatter: a.title.slice(0, 12),
                position: 'insideMiddleTop' as const,
                color: '#F59E0B',
                backgroundColor: isDark ? '#272010' : '#FEF3C7',
                borderColor: 'rgba(245, 158, 11, 0.45)',
                borderWidth: 1,
                borderRadius: 4,
                padding: [2, 6],
                fontSize: 10,
              },
              lineStyle: {
                color: 'rgba(245, 158, 11, 0.55)',
                type: 'dotted' as const,
                width: 1.5,
              },
            }))
        : [];

    const markLineData = [...releaseMarkLines, ...annotationMarkLines];

    const forecastActive =
      showForecast && mode === 'daily' && Boolean(data.forecast && data.forecast.dates.length > 0);
    const forecastDates = forecastActive ? data.forecast!.dates : [];
    const combinedDates = [...data.dates, ...forecastDates];

    const optionSeries: echarts.SeriesOption[] = data.series.map((s, idx) => {
      const isBar = chartStyle === 'bar';
      const isArea = chartStyle === 'area';
      const paddedData = forecastDates.length > 0
        ? [...s.values, ...forecastDates.map(() => null)]
        : s.values;
      return {
        name: s.label,
        type: isBar ? 'bar' : 'line',
        stack: isBar ? 'total' : undefined,
        smooth: isBar ? undefined : 0.25,
        showSymbol: false,
        symbolSize: 5,
        data: paddedData,
        itemStyle: { color: s.color },
        lineStyle: isBar ? undefined : { width: 2, color: s.color },
        areaStyle: isArea
          ? {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: `${s.color}38` },
                { offset: 1, color: `${s.color}03` },
              ]),
            }
          : undefined,
        markLine:
          idx === 0 && markLineData.length > 0
            ? {
                symbol: ['none', 'none'],
                silent: true,
                data: markLineData,
              }
            : undefined,
      };
    });

    if (showMa7 && mode === 'daily' && data.ma7.length > 0) {
      const paddedMa7 = forecastDates.length > 0
        ? [...data.ma7, ...forecastDates.map(() => null)]
        : data.ma7;
      optionSeries.push({
        name: '7日均线 (总盘)',
        type: 'line',
        smooth: 0.3,
        showSymbol: false,
        data: paddedMa7,
        itemStyle: { color: isDark ? '#E4E4E7' : '#18181B' },
        lineStyle: {
          width: 1.5,
          type: 'dashed',
          color: isDark ? 'rgba(250, 250, 250, 0.65)' : 'rgba(24, 24, 27, 0.65)',
        },
        z: 10,
      });
    }

    if (forecastActive && data.forecast) {
      const prefixNulls = data.dates.slice(0, -1).map(() => null);
      const lastHist = data.total[data.total.length - 1] ?? 0;
      const forecastLine = [...prefixNulls, lastHist, ...data.forecast.values];
      optionSeries.push({
        name: '14日趋势预测',
        type: 'line',
        smooth: 0.25,
        showSymbol: false,
        data: forecastLine,
        itemStyle: { color: tokens.brand },
        lineStyle: {
          width: 2,
          type: 'dotted',
          color: tokens.brand,
        },
        z: 11,
      });
    }

    chart.setOption(
      {
        animationDuration: 300,
        grid: {
          left: 12,
          right: 16,
          top: showReleases ? 34 : 18,
          bottom: data.dates.length > 45 ? 46 : 24,
          containLabel: true,
        },
        tooltip: {
          trigger: 'axis',
          backgroundColor: tooltipBg,
          borderColor: tooltipBorder,
          borderWidth: 1,
          textStyle: { color: fgColor, fontSize: 12 },
          axisPointer: {
            type: 'cross',
            lineStyle: { color: gridColor },
          },
          formatter: (params: unknown) => {
            const list = Array.isArray(params)
              ? (params as Array<{
                  axisValue: string;
                  seriesName: string;
                  value: number;
                  color: string;
                  dataIndex: number;
                }>)
              : [];
            if (list.length === 0) return '';
            const dateStr = list[0].axisValue;
            const dIdx = list[0].dataIndex;
            const totalVal = data.total[dIdx] ?? 0;

            const hasInterp = data.series.some((s) => s.interpolated[dIdx]);
            const hasNeg = data.series.some((s) => s.anomalies[dIdx] === 'NEGATIVE_DELTA');
            const rels = releaseByDate.get(dateStr) ?? [];
            const anns = annotationByDate.get(dateStr) ?? [];

            let html = `<div style="font-family:monospace;font-size:11px;margin-bottom:6px;font-weight:600;">${dateStr}</div>`;
            for (const item of list) {
              html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:16px;font-size:11px;margin:2px 0;">
                <span style="display:inline-flex;align-items:center;gap:6px;">
                  <span style="display:inline-block;width:7px;height:7px;border-radius:99px;background:${item.color};"></span>
                  <span>${item.seriesName}</span>
                </span>
                <span style="font-family:monospace;font-weight:600;">${formatNumber(item.value)}</span>
              </div>`;
            }
            html += `<div style="border-top:1px solid ${tooltipBorder};margin-top:6px;padding-top:5px;display:flex;justify-content:space-between;font-size:11px;font-weight:600;">
              <span>合计</span>
              <span style="font-family:monospace;">${formatNumber(totalVal)}</span>
            </div>`;
            if (rels.length > 0) {
              html += `<div style="margin-top:5px;font-size:11px;color:${tokens.brandText};font-family:monospace;">发版: ${rels
                .map((r) => `v${r.version.replace(/^v/i, '')}`)
                .join(', ')}</div>`;
            }
            if (anns.length > 0) {
              html += `<div style="margin-top:4px;font-size:11px;color:#F59E0B;">事件: ${anns
                .map((a) => a.title)
                .join(' / ')}</div>`;
            }
            if (hasInterp) {
              html += `<div style="margin-top:3px;font-size:10px;color:#F59E0B;">含跨日漏抓均摊估算</div>`;
            }
            if (hasNeg) {
              html += `<div style="margin-top:3px;font-size:10px;color:#EF4444;">检测到负增量回退(已归零保护)</div>`;
            }
            return html;
          },
        },
        legend: {
          show: true,
          bottom: 0,
          type: 'scroll',
          textStyle: { color: textColor, fontSize: 11 },
          itemWidth: 10,
          itemHeight: 8,
        },
        dataZoom:
          combinedDates.length > 45
            ? [
                {
                  type: 'inside',
                  start: 0,
                  end: 100,
                },
              ]
            : [],
        xAxis: {
          type: 'category',
          data: combinedDates,
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 11, fontFamily: 'monospace' },
          axisTick: { show: false },
        },
        yAxis: {
          type: 'value',
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: {
            color: textColor,
            fontSize: 11,
            fontFamily: 'monospace',
            formatter: (v: number) =>
              v >= 1_000_000
                ? `${(v / 1_000_000).toFixed(1)}M`
                : v >= 1_000
                  ? `${(v / 1_000).toFixed(0)}k`
                  : String(v),
          },
        },
        series: optionSeries,
      },
      true
    );
  }, [data, resolvedTheme, tokens, chartStyle, mode, showMa7, showForecast, showReleases, showAnnotations]);

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold mr-2">下载趋势与发版归因</h2>

          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onModeChange('daily')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                mode === 'daily'
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)] font-medium'
                  : 'text-[var(--fg-muted)]'
              }`}
            >
              日增量
            </button>
            <button
              type="button"
              onClick={() => onModeChange('cumulative')}
              className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                mode === 'cumulative'
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)] font-medium'
                  : 'text-[var(--fg-muted)]'
              }`}
            >
              累计总量
            </button>
          </div>

          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            <button
              type="button"
              onClick={() => setChartStyle('area')}
              title="面积图"
              aria-label="面积图"
              className={`p-1.5 rounded cursor-pointer ${
                chartStyle === 'area'
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)]'
                  : 'text-[var(--fg-muted)]'
              }`}
            >
              <AreaChart className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setChartStyle('line')}
              title="折线图"
              aria-label="折线图"
              className={`p-1.5 rounded cursor-pointer ${
                chartStyle === 'line'
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)]'
                  : 'text-[var(--fg-muted)]'
              }`}
            >
              <LineChart className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setChartStyle('bar')}
              title="堆叠柱状图"
              aria-label="堆叠柱状图"
              className={`p-1.5 rounded cursor-pointer ${
                chartStyle === 'bar'
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)]'
                  : 'text-[var(--fg-muted)]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {mode === 'daily' && (
            <>
              <button
                type="button"
                onClick={() => setShowMa7((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                  showMa7
                    ? 'border-brand-border bg-brand-soft text-brand-text'
                    : 'border-[var(--border)] text-[var(--fg-muted)]'
                }`}
              >
                <TrendingUp className="h-3.5 w-3.5" />
                <span>7日均线</span>
              </button>
              <button
                type="button"
                onClick={() => setShowForecast((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                  showForecast
                    ? 'border-brand-border bg-brand-soft text-brand-text'
                    : 'border-[var(--border)] text-[var(--fg-muted)]'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>14日预测</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setShowReleases((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
              showReleases
                ? 'border-brand-border bg-brand-soft text-brand-text'
                : 'border-[var(--border)] text-[var(--fg-muted)]'
            }`}
          >
            <Tag className="h-3.5 w-3.5" />
            <span>发版打点</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAnnotations((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
              showAnnotations
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-500'
                : 'border-[var(--border)] text-[var(--fg-muted)]'
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>事件标注</span>
          </button>

          {hasVscodeTarget && (
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
              <button
                type="button"
                onClick={() => onVscodeModeChange('installs')}
                className={`px-2 py-1 rounded cursor-pointer ${
                  vscodeMode === 'installs'
                    ? 'bg-[var(--surface-muted)] text-[var(--fg)] font-medium'
                    : 'text-[var(--fg-muted)]'
                }`}
              >
                VSC 纯安装
              </button>
              <button
                type="button"
                onClick={() => onVscodeModeChange('total')}
                className={`px-2 py-1 rounded cursor-pointer ${
                  vscodeMode === 'total'
                    ? 'bg-[var(--surface-muted)] text-[var(--fg)] font-medium'
                    : 'text-[var(--fg-muted)]'
                }`}
              >
                含更新
              </button>
            </div>
          )}

          <Link
            href="/compare"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
          >
            <GitCompare className="h-3.5 w-3.5" />
            <span>对比</span>
          </Link>

          <a
            href={`${exportUrlBase}&format=csv`}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </a>
        </div>
      </div>

      <div className="relative w-full h-[340px]">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--surface)]/70 text-xs text-[var(--fg-muted)]">
            正在加载时序趋势...
          </div>
        )}
        {!loading && (!data || data.dates.length === 0 || data.series.length === 0) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-xs text-[var(--fg-muted)]">
            暂无趋势数据，请点击右上角「立即同步」拉取历史或快照指标。
          </div>
        )}
        <div ref={containerRef} className="w-full h-full" />
      </div>
    </section>
  );
}
