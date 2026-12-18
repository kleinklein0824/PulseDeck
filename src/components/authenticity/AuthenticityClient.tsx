'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpenCheck, ShieldCheck } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import type { AuthenticityPayload, AuthenticityPreset } from '@/lib/authenticity';
import { AuthenticityKpiStrip } from './AuthenticityKpiStrip';
import { NoiseWaterfallAndTrendPanel } from './NoiseWaterfallAndTrendPanel';
import { GitHubTrafficPanel } from './GitHubTrafficPanel';
import { AuthorDeductionPanel } from './AuthorDeductionPanel';
import { HonestStatementCard } from './HonestStatementCard';

const PRESET_OPTIONS: Array<{ id: AuthenticityPreset; label: string }> = [
  { id: 'conservative', label: '严格挤水分' },
  { id: 'balanced', label: '均衡推荐' },
  { id: 'relaxed', label: '宽松去噪' },
];

const WINDOW_OPTIONS: Array<{ days: number; label: string }> = [
  { days: 30, label: '30天' },
  { days: 90, label: '90天' },
  { days: 180, label: '180天' },
  { days: 730, label: '全部' },
];

export function AuthenticityClient() {
  const queryClient = useQueryClient();
  const { authenticated, desktopMode } = useAdminAuth();

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [days, setDays] = useState(90);
  const [presetOverride, setPresetOverride] = useState<AuthenticityPreset | undefined>(
    undefined
  );

  const authQuery = useQuery<AuthenticityPayload>({
    queryKey: ['authenticity', selectedProjectId, days, presetOverride ?? 'auto'],
    queryFn: async () => {
      const sp = new URLSearchParams({ days: String(days) });
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      if (presetOverride) sp.set('preset', presetOverride);
      const res = await fetch(`/api/authenticity?${sp.toString()}`, {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Failed to load authenticity audit');
      return res.json();
    },
  });

  const data = authQuery.data;
  const activePreset = presetOverride ?? data?.activeConfig.preset ?? 'balanced';

  async function refreshReport() {
    await queryClient.invalidateQueries({ queryKey: ['authenticity'] });
  }

  async function handlePresetChange(nextPreset: AuthenticityPreset) {
    setPresetOverride(nextPreset);
    if (authenticated || desktopMode) {
      await fetch('/api/authenticity/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scopeKey: selectedProjectId || '__all__',
          preset: nextPreset,
        }),
      }).catch(() => {});
      await refreshReport();
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand-text" />
            <span>真实度审计与实在下载量研判</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            在不改变总览大盘数字的前提下，剥离 npm 生态底噪、发版孤立爬虫尖峰与作者自测，并归档 GitHub Traffic 官方去重独立人数。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="筛选审计项目"
            value={selectedProjectId}
            onChange={(e) => {
              setSelectedProjectId(e.target.value);
              setPresetOverride(undefined);
            }}
            className="h-8 px-2.5 rounded-md font-medium bg-[var(--bg)] border border-[var(--border)]"
          >
            <option value="">全部项目聚合视角</option>
            {(data?.projects ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {WINDOW_OPTIONS.map((w) => (
              <button
                key={w.days}
                type="button"
                onClick={() => setDays(w.days)}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  days === w.days
                    ? 'bg-[var(--surface)] text-[var(--fg)] font-medium border border-[var(--border)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {PRESET_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => void handlePresetChange(opt.id)}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  activePreset === opt.id
                    ? 'bg-brand text-brand-fg font-medium'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Link
            href="/methodology"
            className="h-8 px-2.5 rounded-md border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5"
          >
            <BookOpenCheck className="h-3.5 w-3.5 text-brand-text" />
            <span>数据原理</span>
          </Link>
        </div>
      </div>

      {authQuery.isLoading || !data ? (
        <div className="py-16 text-center text-xs text-[var(--fg-muted)]">
          正在分析各渠道信噪比与计算去噪净量...
        </div>
      ) : (
        <>
          <AuthenticityKpiStrip data={data} />
          <NoiseWaterfallAndTrendPanel report={data.report} />
          <GitHubTrafficPanel data={data} onSynced={refreshReport} />
          <AuthorDeductionPanel
            key={`${data.selectedProjectId || 'all'}::${data.activeConfig.perReleaseMirror}::${data.activeConfig.perReleaseGithub}::${data.activeConfig.perReleaseNpm}`}
            data={data}
            onSaved={refreshReport}
          />
          <HonestStatementCard statements={data.report.statements} />
        </>
      )}
    </div>
  );
}
