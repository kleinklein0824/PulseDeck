'use client';

import React, { useMemo, useState } from 'react';
import { Calculator } from 'lucide-react';
import { addUtcDays, computeSnapshotMetrics } from '@/collectors/delta-engine';
import { formatNumber } from '@/lib/format';

interface PresetCase {
  id: string;
  label: string;
  hasPrev: boolean;
  prevCumulative: number;
  todayCumulative: number;
  gapDays: number;
  note: string;
}

const PRESET_CASES: PresetCase[] = [
  {
    id: 'baseline',
    label: '首次接入基线',
    hasPrev: false,
    prevCumulative: 0,
    todayCumulative: 12500,
    gapDays: 1,
    note: '历史累计 12,500 不应算作今天一天的增量，首日标记 isBaseline=true 且日增记为 0。',
  },
  {
    id: 'daily',
    label: '连续每日差分',
    hasPrev: true,
    prevCumulative: 12500,
    todayCumulative: 12840,
    gapDays: 1,
    note: '间隔 1 天时直接做精确差分：12,840 − 12,500 = +340/日。',
  },
  {
    id: 'gap',
    label: '电脑关机漏抓 3 天均摊',
    hasPrev: true,
    prevCumulative: 12500,
    todayCumulative: 13405,
    gapDays: 3,
    note: '总增量 905 均摊至 3 天（301, 301, 303），余数放至最新一天并标记 isInterpolated=true。',
  },
  {
    id: 'negative',
    label: '删旧包负增量回退保护',
    hasPrev: true,
    prevCumulative: 12500,
    todayCumulative: 12180,
    gapDays: 1,
    note: '上游删除 Release 或统计修正导致累计下降时，日增钳制为 0，保留 rawDelta=-320 并标记 NEGATIVE_DELTA。',
  },
];

export function DeltaSimulatorCard() {
  const [hasPrev, setHasPrev] = useState(true);
  const [prevCumulative, setPrevCumulative] = useState(12500);
  const [todayCumulative, setTodayCumulative] = useState(13405);
  const [gapDays, setGapDays] = useState(3);
  const [activeNote, setActiveNote] = useState(PRESET_CASES[2].note);

  const baseDate = '2026-12-10';
  const todayDate = useMemo(() => addUtcDays(baseDate, Math.max(1, gapDays)), [gapDays]);

  const rows = useMemo(() => {
    const prev = hasPrev
      ? {
          metricDate: baseDate,
          cumulativeDownloads: Math.max(0, prevCumulative),
          secondaryCumulative: 0,
        }
      : null;
    return computeSnapshotMetrics(
      prev,
      todayDate,
      Math.max(0, todayCumulative),
      0
    );
  }, [hasPrev, prevCumulative, todayCumulative, todayDate]);

  function applyPreset(c: PresetCase) {
    setHasPrev(c.hasPrev);
    setPrevCumulative(c.prevCumulative);
    setTodayCumulative(c.todayCumulative);
    setGapDays(c.gapDays);
    setActiveNote(c.note);
  }

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Calculator className="h-4 w-4 text-brand-text" />
            <span>快照差分引擎实时演练（computeSnapshotMetrics 真实算法）</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            针对无日历史接口的平台（GitHub Releases / VS Code / Open VSX），直观查看首次基线、漏抓均摊与负增量保护如何工作。
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {PRESET_CASES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => applyPreset(c)}
            className="px-2.5 py-1 rounded-md border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] text-[11px] cursor-pointer"
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
        <label className="flex items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 h-9 cursor-pointer">
          <input
            type="checkbox"
            checked={hasPrev}
            onChange={(e) => setHasPrev(e.target.checked)}
            className="h-4 w-4 accent-[var(--brand)]"
          />
          <span>存在历史快照基线</span>
        </label>

        <div className="space-y-1">
          <span className="text-[11px] text-[var(--fg-muted)]">上次累计值</span>
          <input
            type="number"
            min={0}
            disabled={!hasPrev}
            value={prevCumulative}
            onChange={(e) => setPrevCumulative(Math.max(0, Number(e.target.value) || 0))}
            className="w-full h-9 px-2.5 rounded-md font-mono bg-[var(--bg)] border border-[var(--border)] disabled:opacity-50"
          />
        </div>

        <div className="space-y-1">
          <span className="text-[11px] text-[var(--fg-muted)]">今日累计值</span>
          <input
            type="number"
            min={0}
            value={todayCumulative}
            onChange={(e) => setTodayCumulative(Math.max(0, Number(e.target.value) || 0))}
            className="w-full h-9 px-2.5 rounded-md font-mono bg-[var(--bg)] border border-[var(--border)]"
          />
        </div>

        <div className="space-y-1">
          <span className="text-[11px] text-[var(--fg-muted)]">间隔天数 (1–10)</span>
          <input
            type="number"
            min={1}
            max={10}
            disabled={!hasPrev}
            value={gapDays}
            onChange={(e) =>
              setGapDays(Math.min(10, Math.max(1, Number(e.target.value) || 1)))
            }
            className="w-full h-9 px-2.5 rounded-md font-mono bg-[var(--bg)] border border-[var(--border)] disabled:opacity-50"
          />
        </div>
      </div>

      {activeNote && (
        <p className="text-[11px] text-brand-text bg-brand-soft border border-brand-border rounded-md px-3 py-1.5">
          说明：{activeNote}
        </p>
      )}

      <div className="overflow-x-auto rounded-md border border-[var(--border)]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--bg)]/60 text-[11px] text-[var(--fg-muted)]">
              <th className="py-2 px-3">UTC 日期</th>
              <th className="py-2 px-3">计算日增量</th>
              <th className="py-2 px-3">累计总量</th>
              <th className="py-2 px-3">原始差值 (rawDelta)</th>
              <th className="py-2 px-3">标记状态</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)] font-mono text-[11px]">
            {rows.map((r) => (
              <tr key={r.metricDate} className="hover:bg-[var(--surface-muted)]/30">
                <td className="py-2 px-3">{r.metricDate}</td>
                <td className="py-2 px-3 font-semibold text-emerald-500">
                  +{formatNumber(r.dailyDownloads)}
                </td>
                <td className="py-2 px-3">{formatNumber(r.cumulativeDownloads)}</td>
                <td className="py-2 px-3 text-[var(--fg-muted)]">
                  {r.rawDelta === null ? 'null' : r.rawDelta}
                </td>
                <td className="py-2 px-3">
                  <div className="flex flex-wrap gap-1">
                    {r.isBaseline && (
                      <span className="px-1.5 py-0.5 rounded border border-sky-500/30 bg-sky-500/10 text-sky-500 text-[10px]">
                        isBaseline
                      </span>
                    )}
                    {r.isInterpolated && (
                      <span className="px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-500 text-[10px]">
                        isInterpolated (均摊补漏)
                      </span>
                    )}
                    {r.anomalyFlag && (
                      <span className="px-1.5 py-0.5 rounded border border-red-500/30 bg-red-500/10 text-red-500 text-[10px]">
                        {r.anomalyFlag}
                      </span>
                    )}
                    {!r.isBaseline && !r.isInterpolated && !r.anomalyFlag && (
                      <span className="text-[var(--fg-muted)]">正常精确差分</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
