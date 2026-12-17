'use client';

import React from 'react';
import Link from 'next/link';
import { BookOpenCheck, Flag, Radar, ShieldCheck, Star } from 'lucide-react';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import type { MilestoneProjection } from '@/lib/analytics';

interface MilestoneForecastCardProps {
  downloadMilestone?: MilestoneProjection;
  starMilestone?: MilestoneProjection | null;
  integrityScore?: number | null;
}

export function MilestoneForecastCard({
  downloadMilestone,
  starMilestone,
  integrityScore,
}: MilestoneForecastCardProps) {
  if (!downloadMilestone) return null;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
      {/* Download Milestone */}
      <div className={starMilestone ? 'md:col-span-5 space-y-1.5' : 'md:col-span-9 space-y-1.5'}>
        <div className="flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <Flag className="h-3.5 w-3.5 text-brand-text" />
            <span>下一个下载里程碑: {formatCompactNumber(downloadMilestone.target)}</span>
          </span>
          <span className="font-mono text-[11px] text-[var(--fg-muted)]">
            {downloadMilestone.progressPct}%
            {downloadMilestone.etaDays !== null
              ? ` · 预计 ${downloadMilestone.etaDays} 天达成`
              : ''}
          </span>
        </div>
        <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
          <div
            className="h-full rounded-full bg-brand transition-all"
            style={{ width: `${Math.max(2, downloadMilestone.progressPct)}%` }}
          />
        </div>
        <div className="text-[11px] font-mono text-[var(--fg-muted)]">
          当前 {formatNumber(downloadMilestone.current)} / {formatNumber(downloadMilestone.target)}
        </div>
      </div>

      {/* Star Milestone */}
      {starMilestone && (
        <div className="md:col-span-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Star className="h-3.5 w-3.5 text-amber-500" />
              <span>下一个 Star 里程碑: {formatCompactNumber(starMilestone.target)}</span>
            </span>
            <span className="font-mono text-[11px] text-[var(--fg-muted)]">
              {starMilestone.progressPct}%
              {starMilestone.etaDays !== null
                ? ` · 约 ${starMilestone.etaDays} 天`
                : ''}
            </span>
          </div>
          <div className="h-2 rounded-full bg-[var(--surface-muted)] overflow-hidden">
            <div
              className="h-full rounded-full bg-amber-500 transition-all"
              style={{ width: `${Math.max(2, starMilestone.progressPct)}%` }}
            />
          </div>
          <div className="text-[11px] font-mono text-[var(--fg-muted)]">
            当前 ★ {formatNumber(starMilestone.current)} / {formatNumber(starMilestone.target)}
          </div>
        </div>
      )}

      {/* Data Integrity Score + Workbench & Methodology Quick Links */}
      <div className="md:col-span-3 flex flex-wrap md:justify-end gap-2">
        <Link
          href="/workbench"
          className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md border border-brand-border bg-brand-soft text-brand-text hover:opacity-90 transition-opacity text-xs"
          title="打开 What-If 沙盘推演与异动归因工作台"
        >
          <Radar className="h-3.5 w-3.5 shrink-0" />
          <span className="font-medium">What-If 沙盘</span>
        </Link>
        <Link
          href="/methodology"
          className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] transition-colors text-xs"
        >
          <ShieldCheck
            className={`h-4 w-4 shrink-0 ${
              (integrityScore ?? 100) >= 90 ? 'text-emerald-500' : 'text-amber-500'
            }`}
          />
          <div>
            <div className="font-medium flex items-center gap-1">
              <span>数据可信度与原理</span>
              <BookOpenCheck className="h-3 w-3 text-[var(--fg-muted)]" />
            </div>
            <div className="text-[11px] font-mono text-[var(--fg-muted)]">
              {integrityScore !== null && integrityScore !== undefined
                ? `健康分 ${integrityScore}/100`
                : '查看采集与计算说明'}
            </div>
          </div>
        </Link>
      </div>
    </div>
  );
}
