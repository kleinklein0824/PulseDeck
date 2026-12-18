'use client';

import React from 'react';
import { Award, Filter, Layers, Users } from 'lucide-react';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import type { AuthenticityPayload } from '@/lib/authenticity';

const GRADE_STYLES: Record<'A' | 'B' | 'C' | 'D', string> = {
  A: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500',
  B: 'border-brand-border bg-brand-soft text-brand-text',
  C: 'border-amber-500/40 bg-amber-500/15 text-amber-500',
  D: 'border-rose-500/40 bg-rose-500/15 text-rose-500',
};

export function AuthenticityKpiStrip({ data }: { data: AuthenticityPayload }) {
  const { report, traffic } = data;
  const { summary, grade, score, dimensions } = report;

  const lowBound = Math.min(summary.conservativeReal, summary.balancedReal);
  const highBound = Math.max(summary.conservativeReal, summary.balancedReal);
  const hasTrafficArchive = traffic.summary.archivedDays > 0;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
      {/* Card 1: Raw vs Estimated Real */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>估算实在下载量</span>
          <Filter className="h-3.5 w-3.5 text-brand-text" />
        </div>
        <div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl font-bold font-mono tracking-tight">
              {formatNumber(summary.estimatedReal)}
            </span>
            <span className="text-xs font-mono text-[var(--fg-muted)]">
              / 原始 {formatCompactNumber(summary.rawTotal)}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] font-mono">
            <span className="px-1.5 py-0.5 rounded bg-brand-soft text-brand-text border border-brand-border">
              稳健区间 {formatCompactNumber(lowBound)}–{formatCompactNumber(highBound)}
            </span>
            <span className="text-[var(--fg-muted)]">
              已剥离水分 {summary.noisePct}%
            </span>
          </div>
        </div>
      </div>

      {/* Card 2: High-Signal Net */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>高信噪比渠道净量</span>
          <Layers className="h-3.5 w-3.5 text-emerald-500" />
        </div>
        <div>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-2xl font-bold font-mono tracking-tight text-emerald-500">
              {formatNumber(summary.highSignalNet)}
            </span>
            <span className="text-xs font-mono text-[var(--fg-muted)]">
              占原始总盘 {summary.highSignalSharePct}%
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-[var(--fg-muted)] leading-relaxed">
            仅计 npmmirror / GitHub Releases / VS Code / Open VSX 净量，天然避开 npm 全球爬虫底噪
          </div>
        </div>
      </div>

      {/* Card 3: Authenticity Score & Grade */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>真实信噪比评级</span>
          <Award className="h-3.5 w-3.5 text-amber-500" />
        </div>
        <div>
          <div className="flex items-center gap-2.5">
            <span
              className={`h-8 w-8 rounded-md border font-mono font-bold text-base inline-flex items-center justify-center ${GRADE_STYLES[grade]}`}
            >
              {grade}
            </span>
            <div>
              <div className="text-xl font-bold font-mono leading-none">
                {score} <span className="text-xs font-normal text-[var(--fg-muted)]">/ 100</span>
              </div>
              {summary.downloadsPerStarReal !== null && (
                <div className="text-[11px] font-mono text-[var(--fg-muted)] mt-1">
                  去噪下载/Star ≈ {summary.downloadsPerStarReal}:1
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-4 gap-1.5 mt-2.5">
            {dimensions.map((d) => (
              <div key={d.key} title={`${d.label}: ${d.score}/${d.maxScore} — ${d.detail}`}>
                <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-brand"
                    style={{ width: `${Math.round((d.score / d.maxScore) * 100)}%` }}
                  />
                </div>
                <div className="text-[9px] font-mono text-[var(--fg-muted)] truncate mt-0.5">
                  {d.score}/{d.maxScore}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Card 4: GitHub Traffic Uniques */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between gap-2.5">
        <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
          <span>GitHub 官方去重独立人数</span>
          <Users className="h-3.5 w-3.5 text-sky-500" />
        </div>
        <div>
          {hasTrafficArchive ? (
            <>
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-2xl font-bold font-mono tracking-tight text-sky-500">
                  {formatNumber(traffic.summary.totalClonesUniques)}
                </span>
                <span className="text-xs font-mono text-[var(--fg-muted)]">
                  独立克隆 / {formatNumber(traffic.summary.totalViewsUniques)} 独立访客
                </span>
              </div>
              <div className="mt-1.5 text-[11px] font-mono text-[var(--fg-muted)]">
                本地永久已归档 {traffic.summary.archivedDays} 天（突破 GitHub 14 天上限）
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-semibold text-[var(--fg-muted)]">
                {traffic.repoSlugs.length === 0
                  ? '当前作用域未关联 GitHub 仓库'
                  : !traffic.hasToken
                    ? '未连接 GitHub 账号'
                    : !traffic.hasTrafficScope
                      ? '需授权 public_repo 权限'
                      : '待同步归档 Traffic 数据'}
              </div>
              <div className="mt-1.5 text-[11px] text-[var(--fg-muted)] leading-relaxed">
                在下方「GitHub Traffic 归档面板」一键同步即可获得按账号/IP 去重后的真实独立访客与克隆人数。
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
