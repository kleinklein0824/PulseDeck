'use client';

import React from 'react';
import Link from 'next/link';
import { Calendar, Plus, RefreshCw } from 'lucide-react';
import { formatRelativeTime } from '@/lib/format';
import type { Granularity } from '@/lib/analytics';
import {
  ProjectSmartSelect,
  type ProjectSelectOption,
} from '@/components/shared/ProjectSmartSelect';

export type RangePreset = '7d' | '30d' | '90d' | '1y' | 'all' | 'custom';

interface TopControlBarProps {
  projects: ProjectSelectOption[];
  selectedProjectId: string;
  onProjectChange: (id: string) => void;
  rangePreset: RangePreset;
  onRangePresetChange: (preset: RangePreset) => void;
  customFrom: string;
  customTo: string;
  onCustomRangeChange: (from: string, to: string) => void;
  granularity: Granularity;
  onGranularityChange: (g: Granularity) => void;
  syncStatus: {
    lastSyncedAt: number | null;
    status: string;
    errorCount: number;
  };
  syncing: boolean;
  onSyncTrigger: () => void;
}

const PRESETS: Array<{ key: RangePreset; label: string }> = [
  { key: '7d', label: '7天' },
  { key: '30d', label: '30天' },
  { key: '90d', label: '90天' },
  { key: '1y', label: '1年' },
  { key: 'all', label: '全部' },
  { key: 'custom', label: '自定义' },
];

const GRANULARITIES: Array<{ key: Granularity; label: string }> = [
  { key: 'day', label: '日' },
  { key: 'week', label: '周' },
  { key: 'month', label: '月' },
];

export function TopControlBar({
  projects,
  selectedProjectId,
  onProjectChange,
  rangePreset,
  onRangePresetChange,
  customFrom,
  customTo,
  onCustomRangeChange,
  granularity,
  onGranularityChange,
  syncStatus,
  syncing,
  onSyncTrigger,
}: TopControlBarProps) {
  const statusDotColor =
    syncStatus.errorCount > 0 || syncStatus.status === 'failed'
      ? 'bg-amber-500'
      : syncStatus.lastSyncedAt
        ? 'bg-emerald-500'
        : 'bg-zinc-400';

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <ProjectSmartSelect
          projects={projects}
          value={selectedProjectId}
          onChange={onProjectChange}
          ariaLabel="筛选项目"
          allOptionLabel="全部项目聚合总盘"
        />

        <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => onRangePresetChange(p.key)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                rangePreset === p.key
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {rangePreset === 'custom' && (
          <div className="inline-flex items-center gap-1.5 text-xs font-mono">
            <Calendar className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
            <input
              type="date"
              value={customFrom}
              onChange={(e) => onCustomRangeChange(e.target.value, customTo)}
              className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-xs"
            />
            <span className="text-[var(--fg-muted)]">~</span>
            <input
              type="date"
              value={customTo}
              onChange={(e) => onCustomRangeChange(customFrom, e.target.value)}
              className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--bg)] text-xs"
            />
          </div>
        )}

        <div className="inline-flex items-center rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {GRANULARITIES.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => onGranularityChange(g.key)}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                granularity === g.key
                  ? 'bg-[var(--surface-muted)] text-[var(--fg)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between xl:justify-end gap-2.5">
        <div className="inline-flex items-center gap-2 text-xs text-[var(--fg-muted)] px-2">
          <span className={`h-2 w-2 rounded-full ${statusDotColor}`} />
          <span className="font-mono">
            同步于 {formatRelativeTime(syncStatus.lastSyncedAt)}
          </span>
          {syncStatus.errorCount > 0 && (
            <span className="text-amber-500 font-mono">({syncStatus.errorCount} 异常)</span>
          )}
        </div>

        <button
          type="button"
          onClick={onSyncTrigger}
          disabled={syncing}
          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-medium border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          <span>{syncing ? '正在同步...' : '立即同步'}</span>
        </button>

        <Link
          href="/targets?discover=1"
          className="h-8 inline-flex items-center gap-1.5 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>发现 / 添加项目</span>
        </Link>
      </div>
    </div>
  );
}
