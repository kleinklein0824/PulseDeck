'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { SlidersHorizontal, Sparkles, Target } from 'lucide-react';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import { simulateGrowthScenarios } from '@/lib/workbench-engine';

interface GrowthSimulatorCardProps {
  summary: {
    totalCumulative: number;
    dailyBaseline: number;
    baselineSlope: number;
    nextMilestoneTarget: number;
    historicalReleaseLiftPct: number;
  };
}

export function GrowthSimulatorCard({ summary }: GrowthSimulatorCardProps) {
  const { resolvedTheme } = useTheme();
  const { tokens } = useThemePalette();
  const chartEl = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const [goalTarget, setGoalTarget] = useState<number>(() =>
    Math.max(summary.nextMilestoneTarget, summary.totalCumulative + 1000)
  );
  const [horizonDays, setHorizonDays] = useState<number>(90);
  const [releasesPerMonth, setReleasesPerMonth] = useState<number>(2);
  const [releaseLiftPct, setReleaseLiftPct] = useState<number>(
    summary.historicalReleaseLiftPct || 20
  );
  const [weeklyCompoundingPct, setWeeklyCompoundingPct] = useState<number>(3);
  const [promoSpikes, setPromoSpikes] = useState<number>(1);

  const sim = useMemo(
    () =>
      simulateGrowthScenarios({
        currentCumulative: summary.totalCumulative,
        dailyBaseline: summary.dailyBaseline,
        baselineSlope: summary.baselineSlope,
        goalTarget,
        horizonDays,
        releasesPerMonth,
        releaseLiftPct,
        weeklyCompoundingPct,
        promoSpikes,
      }),
    [
      summary.totalCumulative,
      summary.dailyBaseline,
      summary.baselineSlope,
      goalTarget,
      horizonDays,
      releasesPerMonth,
      releaseLiftPct,
      weeklyCompoundingPct,
      promoSpikes,
    ]
  );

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
    if (!chart || sim.dates.length === 0) return;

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
        legend: {
          bottom: 0,
          textStyle: { color: textColor, fontSize: 11 },
        },
        grid: { left: 12, right: 16, top: 20, bottom: 34, containLabel: true },
        xAxis: {
          type: 'category',
          data: sim.dates,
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
            name: '模拟增长曲线 (What-If)',
            type: 'line',
            smooth: 0.25,
            showSymbol: false,
            data: sim.simulatedCumulative,
            itemStyle: { color: tokens.brand },
            lineStyle: { width: 2.5, color: tokens.brand },
            areaStyle: { color: tokens.brandSoft },
          },
          {
            name: '自然惯性基线',
            type: 'line',
            smooth: 0.25,
            showSymbol: false,
            data: sim.baselineCumulative,
            itemStyle: { color: textColor },
            lineStyle: { width: 1.5, type: 'dashed', color: textColor },
          },
          {
            name: '目标达标理想轨迹',
            type: 'line',
            smooth: false,
            showSymbol: false,
            data: sim.requiredCumulative,
            itemStyle: { color: '#F59E0B' },
            lineStyle: { width: 1.5, type: 'dotted', color: '#F59E0B' },
          },
        ],
      },
      true
    );
  }, [sim, resolvedTheme, tokens]);

  const presetTargets = [
    { label: '下个里程碑', value: summary.nextMilestoneTarget },
    { label: '当前 1.5×', value: Math.round(summary.totalCumulative * 1.5) },
    { label: '当前 2×', value: Math.round(summary.totalCumulative * 2) },
  ];

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-brand-text" />
            <span>What-If 增长沙盘与目标达成模拟器</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            动态调节月度发版频率、发版拉动系数（已预置项目历史均值 +{summary.historicalReleaseLiftPct}%）与运营脉冲，推演目标里程碑达成时间。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {presetTargets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setGoalTarget(Math.max(summary.totalCumulative + 100, p.value))}
              className={`px-2 py-1 rounded border cursor-pointer text-[11px] ${
                goalTarget === p.value
                  ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
              }`}
            >
              {p.label} ({formatCompactNumber(p.value)})
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Controls */}
        <div className="lg:col-span-4 space-y-3 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 p-3.5 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] text-[var(--fg-muted)]">目标总下载量</label>
              <input
                type="number"
                min={summary.totalCumulative + 1}
                value={goalTarget}
                onChange={(e) =>
                  setGoalTarget(
                    Math.max(summary.totalCumulative + 1, Number(e.target.value) || 1)
                  )
                }
                className="w-full h-8 px-2.5 rounded border border-[var(--border)] bg-[var(--surface)] font-mono text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] text-[var(--fg-muted)]">推演窗口</label>
              <select
                value={horizonDays}
                onChange={(e) => setHorizonDays(Number(e.target.value))}
                className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
              >
                <option value={30}>未来 30 天</option>
                <option value={60}>未来 60 天</option>
                <option value={90}>未来 90 天</option>
                <option value={180}>未来 180 天</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-[var(--fg-muted)]">发版频率 (次/月)</span>
              <span className="font-mono font-semibold text-brand-text">{releasesPerMonth} 次</span>
            </div>
            <input
              type="range"
              min={0}
              max={8}
              step={1}
              value={releasesPerMonth}
              onChange={(e) => setReleasesPerMonth(Number(e.target.value))}
              className="w-full accent-[var(--brand)] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-[var(--fg-muted)]">每次发版峰值拉动 (%)</span>
              <span className="font-mono font-semibold text-brand-text">+{releaseLiftPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={150}
              step={5}
              value={releaseLiftPct}
              onChange={(e) => setReleaseLiftPct(Number(e.target.value))}
              className="w-full accent-[var(--brand)] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-[var(--fg-muted)]">自然口碑周复合增速 (%)</span>
              <span className="font-mono font-semibold text-brand-text">
                {weeklyCompoundingPct > 0 ? `+${weeklyCompoundingPct}%` : `${weeklyCompoundingPct}%`}
              </span>
            </div>
            <input
              type="range"
              min={-5}
              max={20}
              step={1}
              value={weeklyCompoundingPct}
              onChange={(e) => setWeeklyCompoundingPct(Number(e.target.value))}
              className="w-full accent-[var(--brand)] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-[var(--fg-muted)]">窗口期重点推广/专题脉冲</span>
              <span className="font-mono font-semibold text-brand-text">{promoSpikes} 波</span>
            </div>
            <input
              type="range"
              min={0}
              max={6}
              step={1}
              value={promoSpikes}
              onChange={(e) => setPromoSpikes(Number(e.target.value))}
              className="w-full accent-[var(--brand)] cursor-pointer"
            />
          </div>
        </div>

        {/* Chart & KPIs */}
        <div className="lg:col-span-8 flex flex-col justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
              <div className="text-[10px] text-[var(--fg-muted)] flex items-center gap-1">
                <Target className="h-3 w-3 text-brand-text" />
                <span>模拟预计达成</span>
              </div>
              <div className="text-sm font-semibold font-mono mt-0.5">
                {sim.simulatedEtaDays !== null
                  ? `约 ${sim.simulatedEtaDays} 天达标`
                  : `${horizonDays} 天末达 ${formatCompactNumber(sim.simulatedFinal)}`}
              </div>
              <div className="text-[10px] text-[var(--fg-muted)] font-mono">
                {sim.achievable ? '窗口内可达成目标' : `距目标仍差日均 ${formatNumber(sim.gapDaily)}`}
              </div>
            </div>

            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
              <div className="text-[10px] text-[var(--fg-muted)] flex items-center gap-1">
                <Sparkles className="h-3 w-3 text-emerald-500" />
                <span>较自然惯性加速</span>
              </div>
              <div className="text-sm font-semibold font-mono mt-0.5 text-emerald-500">
                {sim.daysSaved !== null && sim.daysSaved > 0
                  ? `提前 ${sim.daysSaved} 天`
                  : sim.simulatedFinal > sim.baselineFinal
                    ? `多增 +${formatCompactNumber(sim.simulatedFinal - sim.baselineFinal)}`
                    : '与自然趋势持平'}
              </div>
              <div className="text-[10px] text-[var(--fg-muted)] font-mono">
                基线预期: {sim.baselineEtaDays !== null ? `${sim.baselineEtaDays} 天` : '超出 730 天'}
              </div>
            </div>

            <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
              <div className="text-[10px] text-[var(--fg-muted)]">模拟日均 vs 需日均</div>
              <div className="text-sm font-semibold font-mono mt-0.5">
                {formatNumber(sim.simulatedDailyAvg)} / {formatNumber(sim.requiredDailyAvg)}
              </div>
              <div className="text-[10px] text-[var(--fg-muted)] font-mono">
                当前起点日均 {formatNumber(summary.dailyBaseline)}/日
              </div>
            </div>
          </div>

          <div ref={chartEl} className="w-full h-[250px]" />
        </div>
      </div>
    </section>
  );
}
