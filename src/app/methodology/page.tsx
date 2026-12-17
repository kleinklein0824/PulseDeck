'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  BookOpenCheck,
  Database,
  Globe,
  KeyRound,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { NetworkComparisonSection } from '@/components/methodology/NetworkComparisonSection';
import { DeltaSimulatorCard } from '@/components/methodology/DeltaSimulatorCard';
import { AccuracyAndLimitsSection } from '@/components/methodology/AccuracyAndLimitsSection';
import { formatNumber } from '@/lib/format';

interface MethodologyStatusPayload {
  checkedAtMs: number;
  network: {
    proxyMode: 'auto' | 'direct' | 'manual';
    isUsingProxy: boolean;
    hasSystemProxy: boolean;
    hasManualProxy: boolean;
    githubApiHost: string;
  };
  github: {
    hasToken: boolean;
    rateLimit: {
      limit: number;
      remaining: number;
      authenticated: boolean;
    } | null;
  };
  catalogCache: {
    itemCount: number | null;
    lastCheckedAtMs: number | null;
    ageHours: number | null;
  };
  integrity: {
    overallScore: number;
    totalProjects: number;
    totalTargets: number;
    countedTargets: number;
    metadataOnlyTargets: number;
    errorTargets: number;
    interpolatedDays30d: number;
    negativeDeltaDays30d: number;
  };
}

export default function MethodologyPage() {
  const statusQuery = useQuery<MethodologyStatusPayload>({
    queryKey: ['methodology-status'],
    queryFn: async () => {
      const res = await fetch('/api/methodology');
      if (!res.ok) throw new Error('Failed to load methodology status');
      return res.json();
    },
  });

  const data = statusQuery.data;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-brand-text" />
            <span>数据获取原理、网络机制与可靠性中心</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            透明公开 6 大平台接口采集方式、国内直连 vs VPN 代理差异、防重复计数规则、差分补漏算法与真实精准度边界。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          <Link
            href="/settings"
            className="h-8 px-3 rounded-md font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5"
          >
            <Wifi className="h-3.5 w-3.5" />
            <span>前往设置执行实时体检</span>
          </Link>
          <Link
            href="/workbench"
            className="h-8 px-3 rounded-md border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5"
          >
            <Activity className="h-3.5 w-3.5" />
            <span>打开智能研判工作台</span>
          </Link>
        </div>
      </div>

      {/* Live runtime telemetry banner */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[var(--fg-muted)]">
            <span>当前网络出口模式</span>
            <Globe className="h-3.5 w-3.5 text-sky-500" />
          </div>
          <div className="text-sm font-semibold font-mono">
            {data
              ? data.network.isUsingProxy
                ? `代理通道 (${data.network.proxyMode})`
                : `国内直连 (${data.network.proxyMode})`
              : '读取中...'}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] font-mono">
            GitHub 节点: {data?.network.githubApiHost ?? 'api.github.com'}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[var(--fg-muted)]">
            <span>GitHub API 认证配额</span>
            <KeyRound className="h-3.5 w-3.5 text-amber-500" />
          </div>
          <div className="text-sm font-semibold font-mono">
            {data
              ? data.github.hasToken
                ? 'PAT 已配置 (5,000/h)'
                : '匿名模式 (60/h)'
              : '读取中...'}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] font-mono">
            {data?.github.rateLimit
              ? `最近剩余 ${data.github.rateLimit.remaining}/${data.github.rateLimit.limit}`
              : '未发起本次会话 GitHub 请求'}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[var(--fg-muted)]">
            <span>DSH 生态目录缓存</span>
            <Database className="h-3.5 w-3.5 text-brand-text" />
          </div>
          <div className="text-sm font-semibold font-mono">
            {data?.catalogCache.itemCount
              ? `${formatNumber(data.catalogCache.itemCount)} 款插件`
              : '尚未拉取目录'}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] font-mono">
            {data?.catalogCache.ageHours !== null && data?.catalogCache.ageHours !== undefined
              ? `缓存距今 ${data.catalogCache.ageHours} 小时 (6h TTL + ETag)`
              : '支持 ETag 304 与离线索引兜底'}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[var(--fg-muted)]">
            <span>当前数据健康分</span>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <div className="text-sm font-semibold font-mono">
            {data ? `${data.integrity.overallScore} / 100` : '读取中...'}
          </div>
          <div className="text-[11px] text-[var(--fg-muted)] font-mono">
            {data
              ? `计入 ${data.integrity.countedTargets} · 隔离 ${data.integrity.metadataOnlyTargets} · 补漏 ${data.integrity.interpolatedDays30d} 日`
              : '正在统计本地质量指标'}
          </div>
        </div>
      </div>

      <NetworkComparisonSection />
      <DeltaSimulatorCard />
      <AccuracyAndLimitsSection />
    </div>
  );
}
