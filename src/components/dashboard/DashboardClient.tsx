'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAdminAuth } from '@/components/providers';
import { useLiveMonitor } from '@/components/live/LiveMonitorProvider';
import type { Granularity, VscodeMode } from '@/lib/analytics';
import { TopControlBar, type RangePreset } from './TopControlBar';
import { QuickAddBar } from './QuickAddBar';
import { KpiGrid } from './KpiGrid';
import { MilestoneForecastCard } from './MilestoneForecastCard';
import { ProjectRankingBoard } from './ProjectRankingBoard';
import { MainTrendChart, type TimeseriesPayload } from './MainTrendChart';
import { ChannelBreakdownCard, type ChannelItem } from './ChannelBreakdownCard';
import { ReleaseImpactCard } from './ReleaseImpactCard';
import { AssetsDataTable, type AssetRow } from './AssetsDataTable';
import { DeveloperCreditsCard } from '@/components/layout/DeveloperCreditsCard';
import { SmartDiscoveryModal } from '@/components/targets/SmartDiscoveryModal';
import type { ProjectSelectOption } from '@/components/shared/ProjectSmartSelect';
import type { MilestoneProjection, ReleaseImpactItem } from '@/lib/analytics';
import type { RankedProjectItem } from '@/lib/project-ranking';

function utcDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

interface OverviewPayload {
  range: { from: string; to: string; days: number };
  projects: ProjectSelectOption[];
  projectRankings?: RankedProjectItem[];
  kpis: {
    totalCumulative: number;
    periodDownloads: number;
    periodGrowthPct: number | null;
    latestDayDownloads: number;
    latestDayDate?: string;
    last7dDownloads: number;
    last7dGrowthPct: number | null;
    last30dDownloads: number;
    dailyAvg: number;
    bestMarketRank: number | null;
    totalStars: number;
    starsGrowth7d?: number;
    starsSource?: 'github_api' | 'dsh_catalog' | 'none';
    downloadsPerStar?: number | null;
    downloadMilestone?: MilestoneProjection;
    starMilestone?: MilestoneProjection | null;
    avgRating: number | null;
    totalRatingCount: number;
    dshAuditInfo: Record<string, unknown> | null;
  };
  channels: ChannelItem[];
  assets: AssetRow[];
  releaseImpacts: ReleaseImpactItem[];
  syncStatus: { lastSyncedAt: number | null; status: string; errorCount: number };
}

export function DashboardClient({
  initialProjectId = '',
}: {
  initialProjectId?: string;
}) {
  const queryClient = useQueryClient();
  const { authenticated, setLoginModalOpen } = useAdminAuth();
  const {
    summary: liveSummary,
    recentDelta,
    isPolling: livePolling,
    triggerNow,
    refreshStatus,
  } = useLiveMonitor();

  const [selectedProjectId, setSelectedProjectId] = useState(initialProjectId);
  const [rangePreset, setRangePreset] = useState<RangePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => utcDateOffset(29));
  const [customTo, setCustomTo] = useState(() => utcDateOffset(0));
  const [granularity, setGranularity] = useState<Granularity>('day');
  const [mode, setMode] = useState<'daily' | 'cumulative'>('daily');
  const [vscodeMode, setVscodeMode] = useState<VscodeMode>('installs');
  const [syncing, setSyncing] = useState(false);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [discoverInitialQuery, setDiscoverInitialQuery] = useState('');
  const [seedingDemo, setSeedingDemo] = useState(false);

  const { from, to } = useMemo(() => {
    const today = utcDateOffset(0);
    switch (rangePreset) {
      case '7d':
        return { from: utcDateOffset(6), to: today };
      case '30d':
        return { from: utcDateOffset(29), to: today };
      case '90d':
        return { from: utcDateOffset(89), to: today };
      case '1y':
        return { from: utcDateOffset(364), to: today };
      case 'all':
        return { from: utcDateOffset(729), to: today };
      case 'custom':
        return { from: customFrom, to: customTo };
    }
  }, [rangePreset, customFrom, customTo]);

  const overviewQuery = useQuery<OverviewPayload>({
    queryKey: ['overview', selectedProjectId, from, to, vscodeMode],
    queryFn: async () => {
      const sp = new URLSearchParams({ from, to, vscodeMode });
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      const res = await fetch(`/api/overview?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load overview');
      return res.json();
    },
  });

  const timeseriesQuery = useQuery<TimeseriesPayload>({
    queryKey: ['timeseries', selectedProjectId, from, to, granularity, mode, vscodeMode],
    queryFn: async () => {
      const sp = new URLSearchParams({
        from,
        to,
        granularity,
        mode,
        vscodeMode,
        groupBy: 'platform',
      });
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      const res = await fetch(`/api/timeseries?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load timeseries');
      return res.json();
    },
  });

  const reconcileQuery = useQuery<{ overallScore: number }>({
    queryKey: ['reconcile-lite', selectedProjectId],
    queryFn: async () => {
      const sp = new URLSearchParams();
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      const res = await fetch(`/api/reconcile?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load reconcile');
      return res.json();
    },
  });

  async function handleSyncTrigger() {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    setSyncing(true);
    setSyncBanner(null);
    try {
      if (!selectedProjectId) {
        await triggerNow(true);
        setSyncBanner('已触发全量实时刷新，如有增量变化将自动弹出数据战报。');
        return;
      }

      const res = await fetch('/api/sync/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProjectId,
        }),
      });
      const json = (await res.json()) as {
        succeeded?: number;
        failed?: number;
        totalTargets?: number;
        error?: string;
      };
      if (!res.ok) {
        setSyncBanner(`同步失败: ${json.error || res.statusText}`);
      } else {
        setSyncBanner(
          `同步完成：成功 ${json.succeeded ?? 0} / ${json.totalTargets ?? 0} 个目标`
        );
        await queryClient.invalidateQueries({ queryKey: ['overview'] });
        await queryClient.invalidateQueries({ queryKey: ['timeseries'] });
        await refreshStatus();
      }
    } finally {
      setSyncing(false);
    }
  }

  async function handleSeedDemo() {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    setSeedingDemo(true);
    try {
      const res = await fetch('/api/projects/seed-demo', { method: 'POST' });
      if (res.ok) {
        setSyncBanner('已导入 dsh-market 演示项目并完成首轮历史回溯。');
        await queryClient.invalidateQueries({ queryKey: ['overview'] });
        await queryClient.invalidateQueries({ queryKey: ['timeseries'] });
      }
    } finally {
      setSeedingDemo(false);
    }
  }

  function handleOpenDiscovery(queryText: string) {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    setDiscoverInitialQuery(queryText);
    setDiscoverOpen(true);
  }

  const ov = overviewQuery.data;
  const hasVscodeTarget = Boolean(ov?.assets.some((a) => a.platform === 'vscode'));
  const exportParams = new URLSearchParams({ from, to });
  if (selectedProjectId) exportParams.set('projectId', selectedProjectId);

  return (
    <div className="space-y-4">
      <TopControlBar
        projects={ov?.projects ?? []}
        selectedProjectId={selectedProjectId}
        onProjectChange={setSelectedProjectId}
        rangePreset={rangePreset}
        onRangePresetChange={setRangePreset}
        customFrom={customFrom}
        customTo={customTo}
        onCustomRangeChange={(f, t) => {
          setCustomFrom(f);
          setCustomTo(t);
        }}
        granularity={granularity}
        onGranularityChange={setGranularity}
        syncStatus={
          ov?.syncStatus ?? { lastSyncedAt: null, status: 'pending', errorCount: 0 }
        }
        syncing={syncing || livePolling}
        onSyncTrigger={handleSyncTrigger}
      />

      {!initialProjectId && <QuickAddBar onOpenDiscovery={handleOpenDiscovery} />}

      {syncBanner && (
        <div className="rounded-md border border-brand-border bg-brand-soft px-3 py-2 text-xs font-mono text-brand-text flex items-center justify-between">
          <span>{syncBanner}</span>
          <button
            type="button"
            onClick={() => setSyncBanner(null)}
            className="underline cursor-pointer"
          >
            关闭
          </button>
        </div>
      )}

      {ov && ov.projects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-3">
          <h2 className="text-base font-semibold">欢迎使用 PulseDeck 下载量监控中心</h2>
          <p className="text-xs text-[var(--fg-muted)] max-w-lg mx-auto leading-relaxed">
            在上方输入你的 GitHub 仓库链接、dsh-market 页面、npm 包名或 VS Code 插件地址即可自动发现并拉取历史趋势；也可以先一键导入演示数据体验。
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => handleOpenDiscovery('')}
              className="px-4 py-2 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer"
            >
              粘贴项目链接开始监控
            </button>
            <button
              type="button"
              disabled={seedingDemo}
              onClick={() => void handleSeedDemo()}
              className="px-4 py-2 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer disabled:opacity-50"
            >
              {seedingDemo ? '正在导入并回溯...' : '导入 dsh-market 演示项目'}
            </button>
          </div>
        </div>
      ) : (
        <>
          {ov && (
            <KpiGrid
              kpis={ov.kpis}
              rangeDays={ov.range.days}
              liveSummary={liveSummary}
              recentDelta={recentDelta}
            />
          )}

          <MainTrendChart
            data={timeseriesQuery.data}
            loading={timeseriesQuery.isLoading}
            mode={mode}
            onModeChange={setMode}
            vscodeMode={vscodeMode}
            onVscodeModeChange={setVscodeMode}
            hasVscodeTarget={hasVscodeTarget}
            exportUrlBase={`/api/export?${exportParams.toString()}`}
          />

          {ov && (
            <MilestoneForecastCard
              downloadMilestone={ov.kpis.downloadMilestone}
              starMilestone={ov.kpis.starMilestone}
              integrityScore={reconcileQuery.data?.overallScore ?? null}
            />
          )}

          {!initialProjectId && (ov?.projectRankings?.length ?? 0) > 0 && (
            <ProjectRankingBoard
              rankings={ov?.projectRankings ?? []}
              selectedProjectId={selectedProjectId}
              onSelectProject={setSelectedProjectId}
              rangeDays={ov?.range.days ?? 30}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <ChannelBreakdownCard channels={ov?.channels ?? []} />
            <ReleaseImpactCard
              releases={ov?.releaseImpacts ?? []}
              dshAuditInfo={ov?.kpis.dshAuditInfo ?? null}
              bestMarketRank={ov?.kpis.bestMarketRank ?? null}
            />
          </div>

          <AssetsDataTable assets={ov?.assets ?? []} />

          {!initialProjectId && <DeveloperCreditsCard variant="card" />}
        </>
      )}

      <SmartDiscoveryModal
        open={discoverOpen}
        onClose={() => setDiscoverOpen(false)}
        initialQuery={discoverInitialQuery}
        existingProjects={ov?.projects ?? []}
        onCreated={async () => {
          await queryClient.invalidateQueries({ queryKey: ['overview'] });
          await queryClient.invalidateQueries({ queryKey: ['timeseries'] });
        }}
      />
    </div>
  );
}
