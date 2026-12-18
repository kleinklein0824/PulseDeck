'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as echarts from 'echarts';
import { useTheme } from 'next-themes';
import { AlertCircle, CheckCircle2, ExternalLink, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import { useGitHubAccount } from '@/components/account/GitHubAccountProvider';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';
import { formatNumber } from '@/lib/format';
import type { AuthenticityPayload } from '@/lib/authenticity';
import type { RepoTrafficSyncResult } from '@/collectors/github-traffic';

export function GitHubTrafficPanel({
  data,
  onSynced,
}: {
  data: AuthenticityPayload;
  onSynced: () => Promise<void>;
}) {
  const { resolvedTheme } = useTheme();
  const { tokens } = useThemePalette();
  const { authenticated, desktopMode, setLoginModalOpen } = useAdminAuth();
  const { openConnectModal } = useGitHubAccount();

  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<RepoTrafficSyncResult[] | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const chartEl = useRef<HTMLDivElement>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);

  const { traffic } = data;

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
          data: traffic.daily.map((d) => d.date),
          axisLine: { lineStyle: { color: gridColor } },
          axisLabel: { color: textColor, fontSize: 10, fontFamily: 'monospace' },
        },
        yAxis: {
          type: 'value',
          minInterval: 1,
          splitLine: { lineStyle: { color: gridColor, type: 'dashed' } },
          axisLabel: { color: textColor, fontSize: 10, fontFamily: 'monospace' },
        },
        series: [
          {
            name: '独立访客 (Views Uniques)',
            type: 'line',
            smooth: 0.25,
            showSymbol: traffic.daily.length <= 20,
            data: traffic.daily.map((d) => d.viewsUniques),
            lineStyle: { width: 2, color: '#0EA5E9' },
            itemStyle: { color: '#0EA5E9' },
            areaStyle: { color: 'rgba(14, 165, 233, 0.14)' },
          },
          {
            name: '独立克隆人数 (Clones Uniques)',
            type: 'bar',
            barMaxWidth: 16,
            data: traffic.daily.map((d) => d.clonesUniques),
            itemStyle: { color: '#10B981', borderRadius: [3, 3, 0, 0] },
          },
          {
            name: '总克隆次数 (Clones Count)',
            type: 'line',
            smooth: 0.2,
            showSymbol: false,
            data: traffic.daily.map((d) => d.clonesCount),
            lineStyle: { width: 1.5, type: 'dashed', color: textColor },
            itemStyle: { color: textColor },
          },
        ],
      },
      true
    );
  }, [traffic.daily, resolvedTheme, tokens]);

  async function handleSyncTraffic() {
    if (!authenticated && !desktopMode) {
      setLoginModalOpen(true);
      return;
    }
    setSyncing(true);
    setSyncError(null);
    try {
      const res = await fetch('/api/authenticity/traffic/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: data.selectedProjectId || undefined,
        }),
      });
      const json = (await res.json()) as {
        results?: RepoTrafficSyncResult[];
        error?: string;
      };
      if (!res.ok) {
        setSyncError(json.error || '同步 GitHub Traffic 失败');
        return;
      }
      setSyncFeedback(json.results ?? []);
      await onSynced();
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '网络请求失败');
    } finally {
      setSyncing(false);
    }
  }

  const needsAuthOrScope = !traffic.hasToken || !traffic.hasTrafficScope;
  const hasForbiddenMissingScope = Boolean(
    syncFeedback?.some((r) => r.status === 'forbidden' && r.missingScope)
  );

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Users className="h-4 w-4 text-sky-500" />
            <span>GitHub Traffic 官方去重独立人数归档（Uniques）</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            GitHub 官方接口对同账号/IP 做严格去重，但仅保留近 14 天窗口；PulseDeck 每次拉取都会自动永久归档至本地 SQLite。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {needsAuthOrScope && (
            <button
              type="button"
              onClick={openConnectModal}
              className="h-8 px-3 rounded-md text-xs font-medium border border-amber-500/40 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 cursor-pointer"
            >
              {traffic.hasToken ? '重新授权 public_repo 权限' : '连接 GitHub 账号'}
            </button>
          )}
          <button
            type="button"
            disabled={syncing || traffic.repoSlugs.length === 0}
            onClick={() => void handleSyncTraffic()}
            className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? '正在拉取并归档...' : '同步最新 14 天 Traffic'}</span>
          </button>
        </div>
      </div>

      {/* Guidance or feedback banner */}
      {(needsAuthOrScope || hasForbiddenMissingScope) && (
        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-medium text-amber-500">
                读取 GitHub Traffic 需具备仓库 Push 权限及 public_repo（或 repo）作用域
              </div>
              <div className="text-[11px] text-[var(--fg-muted)]">
                {traffic.connectedLogin
                  ? `当前账号 @${traffic.connectedLogin} 暂未授予 public_repo 权限。点击右侧按钮重新授权并勾选 public_repo 后即可读取公开仓库独立人数。`
                  : '请先连接你的 GitHub 账号并勾选推荐的 public_repo 最小权限。'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={openConnectModal}
            className="px-2.5 py-1 rounded bg-amber-500 text-zinc-950 font-medium text-[11px] cursor-pointer shrink-0"
          >
            打开 GitHub 授权弹窗
          </button>
        </div>
      )}

      {syncError && (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-500 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{syncError}</span>
        </div>
      )}

      {syncFeedback && syncFeedback.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {syncFeedback.map((r) => (
            <div
              key={r.repoSlug}
              className={`px-2.5 py-1 rounded-md border text-[11px] font-mono inline-flex items-center gap-1.5 ${
                r.status === 'synced'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-500'
              }`}
            >
              {r.status === 'synced' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>
                {r.repoSlug}: {r.message}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8">
          {traffic.daily.length === 0 ? (
            <div className="h-[240px] rounded-md border border-dashed border-[var(--border)] flex flex-col items-center justify-center gap-1.5 text-xs text-[var(--fg-muted)] px-4 text-center">
              <span>尚无已归档的 GitHub Traffic 数据</span>
              <span className="text-[11px]">
                {traffic.repoSlugs.length > 0
                  ? `关联仓库：${traffic.repoSlugs.join(', ')} — 点击右上角「同步最新 14 天 Traffic」即可写入永久历史`
                  : '请先为项目绑定 GitHub 仓库或 GitHub Releases 目标'}
              </span>
            </div>
          ) : (
            <div ref={chartEl} className="w-full h-[240px]" />
          )}
        </div>

        {/* Referrers & summary */}
        <div className="lg:col-span-4 rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>引流来源 (Top Referrers)</span>
            <span className="font-mono text-[10px] text-[var(--fg-muted)]">
              {traffic.summary.archivedDays} 天归档
            </span>
          </div>

          {traffic.referrers.length === 0 ? (
            <div className="text-[11px] text-[var(--fg-muted)] py-8 text-center">
              同步后将展示 GitHub / Google / 知乎 / 掘金 等真实外部引流来源
            </div>
          ) : (
            <div className="space-y-1.5 max-h-[195px] overflow-y-auto pr-1">
              {traffic.referrers.map((ref) => (
                <div
                  key={`${ref.repoSlug}:${ref.referrer}`}
                  className="flex items-center justify-between gap-2 text-xs py-1 border-b border-[var(--border)]/60 last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] truncate flex items-center gap-1">
                      <ExternalLink className="h-3 w-3 text-[var(--fg-muted)] shrink-0" />
                      <span className="truncate">{ref.referrer}</span>
                    </div>
                    {traffic.repoSlugs.length > 1 && (
                      <div className="text-[10px] text-[var(--fg-muted)] truncate">
                        {ref.repoSlug}
                      </div>
                    )}
                  </div>
                  <div className="text-right font-mono text-[11px] shrink-0">
                    <span className="text-sky-500 font-semibold">
                      {formatNumber(ref.viewsUniques)}
                    </span>
                    <span className="text-[var(--fg-muted)]"> 独立 / {formatNumber(ref.viewsCount)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
