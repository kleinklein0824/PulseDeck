'use client';

import React from 'react';
import { ExternalLink, ShieldCheck, Tag } from 'lucide-react';
import { formatNumber, formatPct } from '@/lib/format';
import type { ReleaseImpactItem } from '@/lib/analytics';

interface ReleaseImpactCardProps {
  releases: ReleaseImpactItem[];
  dshAuditInfo: Record<string, unknown> | null;
  bestMarketRank: number | null;
}

export function ReleaseImpactCard({
  releases,
  dshAuditInfo,
  bestMarketRank,
}: ReleaseImpactCardProps) {
  const catalog30dTotal =
    typeof dshAuditInfo?.catalog30dTotal === 'number' ? dshAuditInfo.catalog30dTotal : null;
  const catalog30dNpm =
    typeof dshAuditInfo?.catalog30dNpm === 'number' ? dshAuditInfo.catalog30dNpm : null;
  const catalog30dMirror =
    typeof dshAuditInfo?.catalog30dMirror === 'number'
      ? dshAuditInfo.catalog30dMirror
      : null;
  const auditLabels = Array.isArray(dshAuditInfo?.dshSoAuditLabels)
    ? (dshAuditInfo!.dshSoAuditLabels as string[])
    : [];

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">版本发版拉动归因 &amp; DSH 生态状态</h3>
        <Tag className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
      </div>

      {(bestMarketRank !== null || catalog30dTotal !== null) && (
        <div className="rounded-md border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0" />
            <span className="font-medium">dsh-market 全站排名 #{bestMarketRank ?? '—'}</span>
            {auditLabels.slice(0, 2).map((lbl) => (
              <span
                key={lbl}
                className="px-1.5 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono text-[10px]"
              >
                {lbl}
              </span>
            ))}
          </div>
          {catalog30dTotal !== null && (
            <span className="font-mono text-[11px] text-[var(--fg-muted)]">
              30d 官方对账: {formatNumber(catalog30dTotal)} (npm {formatNumber(catalog30dNpm)} /
              mirror {formatNumber(catalog30dMirror)})
            </span>
          )}
        </div>
      )}

      {releases.length === 0 ? (
        <div className="py-10 text-center text-xs text-[var(--fg-muted)]">
          暂无版本发布记录，同步后将自动关联 GitHub Releases 与 npm 发版日期。
        </div>
      ) : (
        <div className="divide-y divide-[var(--border)]">
          {releases.slice(0, 5).map((rel) => {
            const positive = (rel.liftPct ?? 0) >= 0;
            return (
              <div
                key={`${rel.publishedDate}-${rel.version}`}
                className="py-2 flex items-center justify-between gap-2 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--surface-muted)] border border-[var(--border)] font-mono text-[11px] shrink-0">
                    v{rel.version.replace(/^v/i, '')}
                  </span>
                  <span className="font-mono text-[11px] text-[var(--fg-muted)] shrink-0">
                    {rel.publishedDate}
                  </span>
                  {rel.releaseUrl && (
                    <a
                      href={rel.releaseUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                      aria-label={`查看 ${rel.version} 发布详情`}
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] shrink-0">
                  <span className="hidden sm:inline text-[var(--fg-muted)]">
                    {formatNumber(rel.before7dAvg)} → {formatNumber(rel.after7dAvg)}/日
                  </span>
                  <span
                    className={`w-14 text-right font-medium ${
                      rel.liftPct === null
                        ? 'text-[var(--fg-muted)]'
                        : positive
                          ? 'text-emerald-500'
                          : 'text-red-500'
                    }`}
                  >
                    {rel.liftPct === null ? '—' : formatPct(rel.liftPct)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
