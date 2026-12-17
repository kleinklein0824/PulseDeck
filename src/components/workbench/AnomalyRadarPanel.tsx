'use client';

import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  BookmarkPlus,
  Flame,
  Radar,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import { formatNumber } from '@/lib/format';
import type { AnomalyDetectionResult, DownloadAnomaly } from '@/lib/workbench-engine';

const ATTRIBUTION_BADGE: Record<
  DownloadAnomaly['attribution'],
  { label: string; cls: string }
> = {
  release_driven: {
    label: '发版驱动',
    cls: 'border-brand-border bg-brand-soft text-brand-text',
  },
  event_driven: {
    label: '运营事件驱动',
    cls: 'border-amber-500/35 bg-amber-500/10 text-amber-500',
  },
  sync_outage: {
    label: '同步异常关联',
    cls: 'border-red-500/35 bg-red-500/10 text-red-500',
  },
  unattributed: {
    label: '待归因异动',
    cls: 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]',
  },
};

export function AnomalyRadarPanel({
  selectedProjectId,
  data,
}: {
  selectedProjectId: string;
  data: AnomalyDetectionResult;
}) {
  const queryClient = useQueryClient();
  const { authenticated, setLoginModalOpen } = useAdminAuth();
  const [filter, setFilter] = useState<'all' | 'surge' | 'drop'>('all');
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [promoTitle, setPromoTitle] = useState('');
  const [promoCategory, setPromoCategory] = useState<'article' | 'social' | 'featured' | 'launch'>(
    'social'
  );
  const [submitting, setSubmitting] = useState(false);

  const visible = data.anomalies.filter((a) => filter === 'all' || a.kind === filter);

  async function handlePromoteSubmit(anomaly: DownloadAnomaly, e: React.FormEvent) {
    e.preventDefault();
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    if (!promoTitle.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/annotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProjectId || null,
          eventDate: anomaly.date,
          category: promoCategory,
          title: promoTitle.trim(),
        }),
      });
      if (res.ok) {
        setPromotingId(null);
        setPromoTitle('');
        await queryClient.invalidateQueries({ queryKey: ['workbench'] });
        await queryClient.invalidateQueries({ queryKey: ['insights'] });
        await queryClient.invalidateQueries({ queryKey: ['timeseries'] });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Radar className="h-4 w-4 text-brand-text" />
            <span>智能异动侦测与自动归因雷达</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            基于 14 日滚动基线与 Z-Score 统计检验自动捕捉爆发峰值与异常断崖，并交叉匹配发版、运营标注与采集报错日志。
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs shrink-0">
          {[
            { id: 'all' as const, label: `全部 (${data.totalAnomalies})` },
            { id: 'surge' as const, label: `爆发 (${data.surgeCount})` },
            { id: 'drop' as const, label: `回落 (${data.dropCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors ${
                filter === tab.id
                  ? 'bg-[var(--surface)] text-[var(--fg)] font-medium border border-[var(--border)]'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Summary metrics strip */}
      <div className="grid grid-cols-3 gap-2.5 text-xs">
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
          <div className="text-[10px] text-[var(--fg-muted)]">监测异动事件</div>
          <div className="text-base font-semibold font-mono mt-0.5 flex items-center gap-1.5">
            <Flame className="h-3.5 w-3.5 text-brand-text" />
            <span>{data.totalAnomalies} 次</span>
          </div>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
          <div className="text-[10px] text-[var(--fg-muted)]">自动归因率</div>
          <div className="text-base font-semibold font-mono mt-0.5 text-emerald-500">
            {data.attributedRatePct}%
          </div>
        </div>
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-2.5">
          <div className="text-[10px] text-[var(--fg-muted)]">近 30 日波动指数 (CV)</div>
          <div className="text-base font-semibold font-mono mt-0.5 flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-amber-500" />
            <span>{data.volatilityIndex}</span>
          </div>
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--fg-muted)] rounded-md border border-dashed border-[var(--border)]">
          所选窗口内下载流量走势平稳，未检测到显著统计异动。
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {visible.map((item) => {
            const badge = ATTRIBUTION_BADGE[item.attribution];
            const isSurge = item.kind === 'surge';
            const isPromoting = promotingId === item.id;
            return (
              <div key={item.id} className="py-3 space-y-2 text-xs">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {isSurge ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-mono text-[11px] font-medium">
                        <TrendingUp className="h-3 w-3" />
                        <span>{item.multiplier}× 爆发</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-500 font-mono text-[11px] font-medium">
                        <TrendingDown className="h-3 w-3" />
                        <span>异常回落</span>
                      </span>
                    )}

                    <span className="font-mono font-semibold">{item.date}</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="font-medium">{item.attributionTitle}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] shrink-0">
                    <span>
                      当日 <strong className="text-[var(--fg)]">{formatNumber(item.downloads)}</strong>
                    </span>
                    <span className="text-[var(--fg-muted)]">
                      基线 {formatNumber(item.baselineAvg)}/日
                    </span>
                    <span className="text-[var(--fg-muted)]">Z={item.zScore}</span>

                    {isSurge && item.attribution === 'unattributed' && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!authenticated) {
                            setLoginModalOpen(true);
                            return;
                          }
                          setPromotingId(isPromoting ? null : item.id);
                        }}
                        className="px-2 py-1 rounded border border-brand-border bg-brand-soft text-brand-text hover:opacity-90 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <BookmarkPlus className="h-3 w-3" />
                        <span>补录为增长事件</span>
                      </button>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-[var(--fg-muted)] flex items-center gap-1.5">
                  {item.attribution === 'sync_outage' && (
                    <AlertTriangle className="h-3 w-3 text-red-500 shrink-0" />
                  )}
                  <span>{item.attributionDetail}</span>
                </p>

                {isPromoting && (
                  <form
                    onSubmit={(e) => void handlePromoteSubmit(item, e)}
                    className="flex flex-wrap items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)]"
                  >
                    <select
                      value={promoCategory}
                      onChange={(e) =>
                        setPromoCategory(e.target.value as typeof promoCategory)
                      }
                      className="h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
                    >
                      <option value="social">社媒传播</option>
                      <option value="article">技术文章</option>
                      <option value="featured">市场推荐</option>
                      <option value="launch">发版推广</option>
                    </select>
                    <input
                      type="text"
                      required
                      value={promoTitle}
                      onChange={(e) => setPromoTitle(e.target.value)}
                      placeholder={`记录 ${item.date} 爆发原因（如：HackerNews / 掘金热榜）...`}
                      className="flex-1 min-w-[200px] h-8 px-2.5 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
                    />
                    <button
                      type="submit"
                      disabled={submitting || !promoTitle.trim()}
                      className="h-8 px-3 rounded bg-brand text-brand-fg hover:bg-brand-hover font-medium cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? '保存中...' : '确认归因'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPromotingId(null)}
                      className="h-8 px-2 text-[var(--fg-muted)] cursor-pointer"
                    >
                      取消
                    </button>
                  </form>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
