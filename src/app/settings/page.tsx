'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BellRing,
  BookOpenCheck,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  LogOut,
  Palette,
  Radar,
  Radio,
  RefreshCw,
  Settings,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useGitHubAccount } from '@/components/account/GitHubAccountProvider';
import { GitHubIcon } from '@/components/account/GitHubIcon';
import { DeveloperCreditsCard } from '@/components/layout/DeveloperCreditsCard';
import { AdminAuthGate } from '@/components/targets/AdminAuthGate';
import { useLiveMonitor } from '@/components/live/LiveMonitorProvider';
import { ColorPaletteStudio } from '@/components/theme/ColorPaletteStudio';
import type {
  AccountDiscoveryHandles,
  AccountScanDigest,
  GistSyncMeta,
  GitHubAccountProfile,
} from '@/lib/github-oauth';
import type { LiveMonitorConfig, PopupChannel } from '@/lib/live-monitor-types';
import type { ReconciliationReport } from '@/collectors/reconcile';
import { formatNumber } from '@/lib/format';

type ProxyMode = 'auto' | 'direct' | 'manual';

interface NetworkProbeResult {
  key: string;
  label: string;
  host: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  chinaDirectNote: string;
  error?: string;
}

interface NetworkCheckReport {
  checkedAtMs: number;
  proxyMode: ProxyMode;
  effectiveProxyUrl: string | null;
  githubApiBase: string;
  results: NetworkProbeResult[];
}

interface SettingsPayload {
  hasGithubToken: boolean;
  githubTokenMasked: string | null;
  githubTokenSource?: 'pat' | 'oauth_device' | 'env' | 'none';
  githubAccount?: GitHubAccountProfile | null;
  githubOAuthClientId?: string;
  githubOAuthClientIdSource?: 'settings' | 'env' | 'none';
  accountHandles?: AccountDiscoveryHandles;
  gistSync?: GistSyncMeta;
  accountScanDigest?: AccountScanDigest | null;
  autoSyncHours: number;
  githubRateLimit: {
    limit: number;
    remaining: number;
    used: number;
    resetAtMs: number;
    authenticated: boolean;
  } | null;
  network?: {
    proxyMode: ProxyMode;
    manualProxyUrl: string;
    effectiveProxyUrl: string | null;
    detectedSystemProxy: string | null;
    githubApiBase: string;
  };
  systemStats: {
    dataDir: string;
    dbPath: string;
    dbSizeBytes: number;
    counts: {
      projects: number;
      targets: number;
      dailyMetrics: number;
      releaseEvents: number;
      starSnapshots: number;
    };
  };
  liveMonitor?: LiveMonitorConfig;
}

export default function SettingsPage() {
  return (
    <AdminAuthGate
      title="数据源配置、精准度体检与备份中心"
      description="解锁管理员口令后可配置 GitHub PAT 令牌、执行跨平台数据交叉核验以及导出全量数据库备份。"
    >
      <SettingsContent />
    </AdminAuthGate>
  );
}

function SettingsContent() {
  const queryClient = useQueryClient();
  const {
    openConnectModal,
    openScannerModal,
    disconnect: disconnectGitHub,
    refreshStatus: refreshGitHubStatus,
  } = useGitHubAccount();
  const {
    config: liveMonitorFromCtx,
    isPolling: livePolling,
    updateConfig: updateLiveConfig,
    previewPopup,
    triggerNow,
  } = useLiveMonitor();
  const [tokenInput, setTokenInput] = useState('');
  const [oauthClientIdDraft, setOauthClientIdDraft] = useState<string | null>(null);
  const [savingOauthClientId, setSavingOauthClientId] = useState(false);
  const [gistIdOverride, setGistIdOverride] = useState('');
  const [pushingGist, setPushingGist] = useState(false);
  const [pullingGist, setPullingGist] = useState(false);
  const [gistMsg, setGistMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncHours, setSyncHours] = useState<string>('');
  const [proxyModeDraft, setProxyModeDraft] = useState<ProxyMode | null>(null);
  const [manualProxyDraft, setManualProxyDraft] = useState<string | null>(null);
  const [githubBaseDraft, setGithubBaseDraft] = useState<string | null>(null);
  const [liveDraft, setLiveDraft] = useState<Partial<LiveMonitorConfig>>({});
  const [savingLive, setSavingLive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingNet, setSavingNet] = useState(false);
  const [checkingNet, setCheckingNet] = useState(false);
  const [netError, setNetError] = useState<string | null>(null);
  const [netReport, setNetReport] = useState<NetworkCheckReport | null>(null);
  const [testingGh, setTestingGh] = useState(false);
  const [liveChecking, setLiveChecking] = useState(false);
  const [liveReport, setLiveReport] = useState<ReconciliationReport | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ghQuotaMsg, setGhQuotaMsg] = useState<string | null>(null);

  const settingsQuery = useQuery<SettingsPayload>({
    queryKey: ['app-settings'],
    queryFn: async () => {
      const res = await fetch('/api/settings');
      if (!res.ok) throw new Error('Failed to load settings');
      return res.json();
    },
  });

  const reconcileQuery = useQuery<ReconciliationReport>({
    queryKey: ['reconcile-report'],
    queryFn: async () => {
      const res = await fetch('/api/reconcile');
      if (!res.ok) throw new Error('Failed to load reconcile');
      return res.json();
    },
  });

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const payload: { githubToken?: string; autoSyncHours?: number } = {};
      if (tokenInput.trim()) {
        payload.githubToken = tokenInput.trim();
      }
      if (syncHours) {
        payload.autoSyncHours = Number(syncHours);
      }
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setTokenInput('');
        setNotice('设置已保存，将立即应用于后续所有 GitHub API 与桌面端后台同步。');
        await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
        await refreshGitHubStatus();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveOAuthClientId() {
    setSavingOauthClientId(true);
    setNotice(null);
    try {
      const nextVal = (oauthClientIdDraft ?? s?.githubOAuthClientId ?? '').trim();
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ githubOAuthClientId: nextVal }),
      });
      if (res.ok) {
        setOauthClientIdDraft(null);
        setNotice(
          nextVal
            ? 'GitHub OAuth Client ID 已保存，现在可以直接点击「连接 GitHub」完成设备授权。'
            : '已清除界面配置的 GitHub OAuth Client ID。'
        );
        await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
        await refreshGitHubStatus();
      }
    } finally {
      setSavingOauthClientId(false);
    }
  }

  async function handlePushGist() {
    setPushingGist(true);
    setGistMsg(null);
    try {
      const res = await fetch('/api/github/gist/push', { method: 'POST' });
      const json = (await res.json()) as {
        summary?: string;
        gistUrl?: string;
        error?: string;
      };
      if (!res.ok) {
        setGistMsg({ ok: false, text: json.error || '推送私有 Gist 失败' });
        return;
      }
      setGistMsg({ ok: true, text: `${json.summary ?? '推送成功'}` });
      await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
      await refreshGitHubStatus();
    } finally {
      setPushingGist(false);
    }
  }

  async function handlePullGist() {
    setPullingGist(true);
    setGistMsg(null);
    try {
      const res = await fetch('/api/github/gist/pull', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gistId: gistIdOverride.trim() || undefined }),
      });
      const json = (await res.json()) as {
        summary?: string;
        settingsRestored?: string[];
        error?: string;
      };
      if (!res.ok) {
        setGistMsg({ ok: false, text: json.error || '从私有 Gist 拉取失败' });
        return;
      }
      const restored =
        json.settingsRestored && json.settingsRestored.length > 0
          ? `（已恢复偏好：${json.settingsRestored.join('、')}）`
          : '';
      setGistMsg({ ok: true, text: `拉取合并完成：${json.summary ?? ''}${restored}` });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['app-settings'] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        refreshGitHubStatus(),
      ]);
    } finally {
      setPullingGist(false);
    }
  }

  async function handleClearToken() {
    setSaving(true);
    try {
      await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ githubToken: '' }),
      });
      setNotice('已清除界面配置的 GitHub Token（回退至环境变量或匿名模式）。');
      await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    } finally {
      setSaving(false);
    }
  }

  async function handleTestGithub() {
    setTestingGh(true);
    setGhQuotaMsg(null);
    try {
      const res = await fetch('/api/settings/test-github', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenInput.trim() || undefined }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        authenticated?: boolean;
        limit?: number;
        remaining?: number;
        resetAtMs?: number;
        error?: string;
      };
      if (json.ok) {
        const resetTime = json.resetAtMs
          ? new Date(json.resetAtMs).toLocaleTimeString('zh-CN')
          : '';
        setGhQuotaMsg(
          `连通成功（${json.authenticated ? '已认证 5000/h' : '匿名 60/h'}）：剩余配额 ${json.remaining} / ${json.limit}，重置于 ${resetTime}`
        );
        await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
      } else {
        setGhQuotaMsg(`测试失败：${json.error}`);
      }
    } finally {
      setTestingGh(false);
    }
  }

  async function handleRunLiveReconcile() {
    setLiveChecking(true);
    try {
      const res = await fetch('/api/reconcile?live=1');
      if (res.ok) {
        const data = (await res.json()) as ReconciliationReport;
        setLiveReport(data);
      }
    } finally {
      setLiveChecking(false);
    }
  }

  const s = settingsQuery.data;
  const report = liveReport ?? reconcileQuery.data;
  const currentAutoHours = syncHours || String(s?.autoSyncHours ?? 6);
  const rate = s?.githubRateLimit;

  const activeProxyMode: ProxyMode = proxyModeDraft ?? s?.network?.proxyMode ?? 'auto';
  const activeManualProxy = manualProxyDraft ?? s?.network?.manualProxyUrl ?? '';
  const activeGithubBase =
    githubBaseDraft ??
    (s?.network?.githubApiBase && s.network.githubApiBase !== 'https://api.github.com'
      ? s.network.githubApiBase
      : '');

  const baseLive = s?.liveMonitor ?? liveMonitorFromCtx;
  const activeLive: LiveMonitorConfig = { ...baseLive, ...liveDraft };

  async function handleSaveLiveMonitor(e: React.FormEvent) {
    e.preventDefault();
    setSavingLive(true);
    setNotice(null);
    try {
      const saved = await updateLiveConfig(activeLive);
      if (saved) {
        setLiveDraft({});
        setNotice('实时脉冲轮询与桌面战报弹窗策略已保存并生效。');
      }
    } finally {
      setSavingLive(false);
    }
  }

  async function handleSaveNetwork(e: React.FormEvent) {
    e.preventDefault();
    setSavingNet(true);
    setNetError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proxyMode: activeProxyMode,
          manualProxyUrl: activeManualProxy,
          githubApiBase: activeGithubBase,
        }),
      });
      const json = (await res.json()) as { saved?: boolean; error?: string };
      if (!res.ok) {
        setNetError(json.error ?? '保存网络配置失败');
        return;
      }
      setProxyModeDraft(null);
      setManualProxyDraft(null);
      setGithubBaseDraft(null);
      setNotice('国内直连 / 代理网络配置已保存，将立即用于后续采集请求。');
      await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
    } finally {
      setSavingNet(false);
    }
  }

  async function handleRunNetworkCheck() {
    setCheckingNet(true);
    setNetError(null);
    try {
      const res = await fetch('/api/settings/network-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proxyMode: activeProxyMode,
          manualProxyUrl: activeManualProxy,
          githubApiBase: activeGithubBase,
        }),
      });
      if (!res.ok) {
        setNetError('网络连通性检测请求失败');
        return;
      }
      const data = (await res.json()) as NetworkCheckReport;
      setNetReport(data);
    } finally {
      setCheckingNet(false);
    }
  }

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Settings className="h-4 w-4 text-brand-text" />
            <span>数据源配置、外观配色与体检中心</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            自定义 Apple / Google 灵感主题配色盘、配置 GitHub Token（限额 60 → 5,000/h），或排查国内网络与多源对账精准度。
          </p>
        </div>
        <Link
          href="/methodology"
          className="h-8 px-3 rounded-md text-xs font-medium border border-brand-border bg-brand-soft text-brand-text hover:opacity-90 inline-flex items-center gap-1.5 shrink-0"
        >
          <BookOpenCheck className="h-3.5 w-3.5" />
          <span>查看数据原理与可靠性报告</span>
        </Link>
      </div>

      {/* 0. Theme & Color Palette Studio */}
      <section
        id="appearance"
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 scroll-mt-20"
      >
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Palette className="h-4 w-4 text-brand-text" />
            <span>主题外观与自定义配色盘（Apple / Google 设计语言）</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            支持 8 套 Apple HIG 与 Google Material 3 灵感预设，或通过自由色盘定制任意主色并自动校验 WCAG 对比度。
          </p>
        </div>
        <ColorPaletteStudio />
      </section>

      {notice && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-500 flex items-center gap-2">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* 1. GitHub Account, OAuth Client ID, Token & Auto Sync */}
      <form
        id="github-account"
        onSubmit={handleSaveSettings}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <GitHubIcon className="h-4 w-4 text-amber-500" />
            <span>GitHub 账号连接、API 令牌与同步策略</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {s?.githubTokenSource && s.githubTokenSource !== 'none' && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-sky-500/30 bg-sky-500/10 text-sky-500">
                当前生效来源：
                {s.githubTokenSource === 'pat'
                  ? '手动 PAT'
                  : s.githubTokenSource === 'oauth_device'
                    ? 'GitHub OAuth'
                    : '环境变量'}
              </span>
            )}
            {s?.hasGithubToken && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-500">
                已启用：{s.githubTokenMasked}
              </span>
            )}
          </div>
        </div>

        {/* GitHub OAuth Connected Card */}
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {s?.githubAccount ? (
              <div className="flex items-center gap-3 min-w-0">
                {s.githubAccount.avatarUrl ? (
                  <Image
                    src={s.githubAccount.avatarUrl}
                    alt={s.githubAccount.login}
                    width={36}
                    height={36}
                    unoptimized
                    className="h-9 w-9 rounded-full border border-[var(--border)]"
                  />
                ) : (
                  <GitHubIcon className="h-7 w-7" />
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-semibold">
                      {s.githubAccount.name || s.githubAccount.login}
                    </span>
                    <span className="text-xs font-mono text-[var(--fg-muted)]">
                      @{s.githubAccount.login}
                    </span>
                    {s.githubAccount.scopes.map((sc) => (
                      <span
                        key={sc}
                        className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--fg-muted)]"
                      >
                        {sc}
                      </span>
                    ))}
                  </div>
                  <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                    已通过 Device Flow 授权 · 可直接扫描名下仓库并联动 npm / VS Code / dsh-market 自动识别
                  </p>
                </div>
              </div>
            ) : (
              <div>
                <div className="text-xs font-medium">尚未连接 GitHub 账号（Device Flow）</div>
                <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                  连接后免手动配置 PAT 即可获得 5,000 次/小时配额，并可一键扫描名下项目。
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openConnectModal}
                className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
              >
                <GitHubIcon className="h-3.5 w-3.5" />
                <span>{s?.githubAccount ? '重新授权 GitHub' : '连接 GitHub'}</span>
              </button>
              {s?.githubAccount && (
                <>
                  <button
                    type="button"
                    onClick={openScannerModal}
                    className="h-8 px-3 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Radar className="h-3.5 w-3.5 text-brand-text" />
                    <span>扫描我的项目</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectGitHub()}
                    className="h-8 px-2.5 rounded-md text-xs border border-red-500/30 text-red-500 hover:bg-red-500/10 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>断开</span>
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="pt-2.5 border-t border-[var(--border)] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[var(--fg-muted)]">
                GitHub OAuth App Client ID（在{' '}
                <a
                  href="https://github.com/settings/applications/new"
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand-text hover:underline inline-flex items-center gap-0.5"
                >
                  <span>github.com/settings/applications/new</span>
                  <ExternalLink className="h-3 w-3" />
                </a>{' '}
                创建并勾选 <strong>Enable Device Flow</strong>，无需 Client Secret）
              </span>
              {s?.githubOAuthClientIdSource && s.githubOAuthClientIdSource !== 'none' && (
                <span className="font-mono text-[10px] text-emerald-500">
                  来源：{s.githubOAuthClientIdSource === 'settings' ? '界面保存' : '环境变量'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={oauthClientIdDraft ?? s?.githubOAuthClientId ?? ''}
                onChange={(e) => setOauthClientIdDraft(e.target.value)}
                placeholder="输入 OAuth App Client ID（例如 Ov23li...）"
                className="flex-1 min-w-[240px] h-8 px-2.5 rounded-md text-xs font-mono bg-[var(--surface)] border border-[var(--border)]"
              />
              <button
                type="button"
                disabled={savingOauthClientId}
                onClick={() => void handleSaveOAuthClientId()}
                className="h-8 px-3 rounded-md text-xs border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] cursor-pointer disabled:opacity-50"
              >
                {savingOauthClientId ? '保存中...' : '保存 Client ID'}
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2 space-y-1">
            <label className="text-xs text-[var(--fg-muted)] flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5 text-amber-500" />
              <span>高级：手动 Personal Access Token（可选，若填写将优先于 OAuth Token）</span>
            </label>
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder={s?.hasGithubToken ? '输入新 PAT 以覆盖，或留空保持不变...' : 'ghp_... 或 github_pat_...'}
              className="w-full h-9 px-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">桌面端自动同步周期</label>
            <select
              value={currentAutoHours}
              onChange={(e) => setSyncHours(e.target.value)}
              className="w-full h-9 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
            >
              <option value="1">每 1 小时</option>
              <option value="3">每 3 小时</option>
              <option value="6">每 6 小时（推荐）</option>
              <option value="12">每 12 小时</option>
              <option value="24">每 24 小时</option>
            </select>
          </div>
        </div>

        {rate && (
          <div className="space-y-1 text-xs">
            <div className="flex justify-between font-mono text-[11px] text-[var(--fg-muted)]">
              <span>
                最近监测 GitHub API 剩余配额：{rate.remaining} / {rate.limit}
              </span>
              <span>重置时间：{new Date(rate.resetAtMs).toLocaleTimeString('zh-CN')}</span>
            </div>
            <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
              <div
                className="h-full rounded-full bg-emerald-500"
                style={{ width: `${Math.round((rate.remaining / Math.max(1, rate.limit)) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {ghQuotaMsg && <p className="text-xs font-mono text-emerald-500">{ghQuotaMsg}</p>}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="h-8 px-3.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存配置'}
          </button>
          <button
            type="button"
            disabled={testingGh}
            onClick={() => void handleTestGithub()}
            className="h-8 px-3 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            {testingGh && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>测试 GitHub 连通与限额</span>
          </button>
          {s?.hasGithubToken && (
            <button
              type="button"
              onClick={() => void handleClearToken()}
              className="h-8 px-3 rounded-md text-xs text-red-500 border border-red-500/30 hover:bg-red-500/10 cursor-pointer"
            >
              清除令牌
            </button>
          )}
        </div>
      </form>

      {/* 2. Real-time Polling & Desktop Popup Notifications */}
      <form
        id="live-monitor"
        onSubmit={handleSaveLiveMonitor}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Radio className="h-4 w-4 text-brand-text" />
              <span>实时监控轮询与桌面弹窗通知</span>
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              打开桌面版软件时自动拉取最新数据并弹窗播报累计总量与今日新增；后台持续轮询监测下载上升、Star 增长、版本发布与里程碑突破。
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={activeLive.enabled}
              onChange={(e) => setLiveDraft((d) => ({ ...d, enabled: e.target.checked }))}
              className="h-4 w-4 accent-[var(--brand)] rounded"
            />
            <span>启用后台实时轮询</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">轮询周期</label>
            <select
              value={String(activeLive.pollIntervalMinutes)}
              onChange={(e) =>
                setLiveDraft((d) => ({ ...d, pollIntervalMinutes: Number(e.target.value) }))
              }
              className="w-full h-9 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
            >
              <option value="1">每 1 分钟（极速实时）</option>
              <option value="3">每 3 分钟</option>
              <option value="5">每 5 分钟（推荐）</option>
              <option value="10">每 10 分钟</option>
              <option value="15">每 15 分钟</option>
              <option value="30">每 30 分钟</option>
              <option value="60">每 60 分钟</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">下载上升弹窗阈值 (+N)</label>
            <input
              type="number"
              min={1}
              max={1000000}
              value={activeLive.minDownloadDelta}
              onChange={(e) =>
                setLiveDraft((d) => ({
                  ...d,
                  minDownloadDelta: Math.max(1, Number(e.target.value) || 1),
                }))
              }
              className="w-full h-9 px-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">弹窗呈现方式</label>
            <select
              value={activeLive.popupChannel}
              onChange={(e) =>
                setLiveDraft((d) => ({ ...d, popupChannel: e.target.value as PopupChannel }))
              }
              className="w-full h-9 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
            >
              <option value="both">桌面悬浮战报卡 + 应用内雷达</option>
              <option value="desktop_card">仅桌面右下角悬浮战报卡</option>
              <option value="in_app">仅应用内浮动弹窗</option>
              <option value="system_toast">Windows 原生系统通知</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">弹窗停留时长 (秒)</label>
            <input
              type="number"
              min={4}
              max={30}
              value={activeLive.popupDurationSec}
              onChange={(e) =>
                setLiveDraft((d) => ({
                  ...d,
                  popupDurationSec: Math.min(30, Math.max(4, Number(e.target.value) || 10)),
                }))
              }
              className="w-full h-9 px-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          <label className="flex items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.startupAutoSync}
              onChange={(e) => setLiveDraft((d) => ({ ...d, startupAutoSync: e.target.checked }))}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>打开软件立即自动刷新一次数据</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.startupPopup}
              onChange={(e) => setLiveDraft((d) => ({ ...d, startupPopup: e.target.checked }))}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>启动刷新后弹出累计与今日战报</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.notifyOnDownloadRise}
              onChange={(e) =>
                setLiveDraft((d) => ({ ...d, notifyOnDownloadRise: e.target.checked }))
              }
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>下载量上升达到阈值时弹窗</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.notifyOnStarRise}
              onChange={(e) => setLiveDraft((d) => ({ ...d, notifyOnStarRise: e.target.checked }))}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>GitHub Stars 新增时弹窗</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.notifyOnMilestone}
              onChange={(e) =>
                setLiveDraft((d) => ({ ...d, notifyOnMilestone: e.target.checked }))
              }
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>突破整数里程碑 (1k/10k/100k...) 弹窗</span>
          </label>
          <label className="flex items-center gap-2 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.notifyOnNewVersion}
              onChange={(e) =>
                setLiveDraft((d) => ({ ...d, notifyOnNewVersion: e.target.checked }))
              }
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>检测到新版本发布时弹窗</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-4 p-2.5 rounded-md border border-[var(--border)] bg-[var(--bg)] text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.soundEnabled}
              onChange={(e) => setLiveDraft((d) => ({ ...d, soundEnabled: e.target.checked }))}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>弹窗时播放柔和提示音</span>
          </label>

          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={activeLive.quietHoursEnabled}
              onChange={(e) =>
                setLiveDraft((d) => ({ ...d, quietHoursEnabled: e.target.checked }))
              }
              className="h-4 w-4 accent-[var(--brand)]"
            />
            <span>启用夜间免打扰时段（仅静默记录，不弹窗）</span>
          </label>

          {activeLive.quietHoursEnabled && (
            <div className="inline-flex items-center gap-1.5 font-mono">
              <select
                value={String(activeLive.quietHoursStart)}
                onChange={(e) =>
                  setLiveDraft((d) => ({ ...d, quietHoursStart: Number(e.target.value) }))
                }
                className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={String(h)}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
              <span className="text-[var(--fg-muted)]">~</span>
              <select
                value={String(activeLive.quietHoursEnd)}
                onChange={(e) =>
                  setLiveDraft((d) => ({ ...d, quietHoursEnd: Number(e.target.value) }))
                }
                className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={String(h)}>
                    {String(h).padStart(2, '0')}:00
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={savingLive}
            className="h-8 px-3.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer disabled:opacity-50"
          >
            {savingLive ? '保存中...' : '保存实时监控策略'}
          </button>
          <button
            type="button"
            onClick={() => void previewPopup()}
            className="h-8 px-3 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <BellRing className="h-3.5 w-3.5 text-amber-500" />
            <span>预览效果弹窗</span>
          </button>
          <button
            type="button"
            disabled={livePolling}
            onClick={() => void triggerNow(true)}
            className="h-8 px-3 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${livePolling ? 'animate-spin' : ''}`} />
            <span>{livePolling ? '正在刷新...' : '立即同步并播报'}</span>
          </button>
        </div>
      </form>

      {/* 3. China Direct Network & Proxy Diagnostics */}
      <form
        onSubmit={handleSaveNetwork}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Globe className="h-4 w-4 text-sky-500" />
              <span>国内直连 / 网络连通性体检与代理设置</span>
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              无代理国内直连可正常刷新 npmmirror、npm 与 VS Code 核心数据；桌面版支持自动读取系统代理，也可手动配置 HTTP 代理或 GitHub API 反代。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            {s?.network?.effectiveProxyUrl ? (
              <span className="px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                当前出口：{s.network.effectiveProxyUrl}
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]">
                当前出口：国内直连（无代理）
              </span>
            )}
            {s?.network?.detectedSystemProxy && (
              <span className="px-2 py-0.5 rounded border border-[var(--border)] text-[var(--fg-muted)]">
                系统代理：{s.network.detectedSystemProxy}
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">网络出口模式</label>
            <select
              value={activeProxyMode}
              onChange={(e) => setProxyModeDraft(e.target.value as ProxyMode)}
              className="w-full h-9 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
            >
              <option value="auto">自动（有系统代理用代理，否则直连）</option>
              <option value="direct">强制国内直连（忽略系统与环境代理）</option>
              <option value="manual">手动指定 HTTP/HTTPS 代理</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">
              手动代理地址（可选，如 Clash/v2ray 端口）
            </label>
            <input
              type="text"
              value={activeManualProxy}
              onChange={(e) => setManualProxyDraft(e.target.value)}
              placeholder="http://127.0.0.1:7890"
              disabled={activeProxyMode === 'direct'}
              className="w-full h-9 px-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)] disabled:opacity-50"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">
              GitHub API 反代基址（无代理加速可选）
            </label>
            <input
              type="text"
              value={activeGithubBase}
              onChange={(e) => setGithubBaseDraft(e.target.value)}
              placeholder="留空默认 https://api.github.com"
              className="w-full h-9 px-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>
        </div>

        {netError && (
          <p className="text-xs text-red-500 flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{netError}</span>
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={savingNet}
            className="h-8 px-3.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer disabled:opacity-50"
          >
            {savingNet ? '保存中...' : '保存网络配置'}
          </button>
          <button
            type="button"
            disabled={checkingNet}
            onClick={() => void handleRunNetworkCheck()}
            className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {checkingNet ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wifi className="h-3.5 w-3.5 text-sky-500" />
            )}
            <span>{checkingNet ? '正在探测 6 大数据源...' : '一键检测 6 大数据源连通性'}</span>
          </button>
          {netReport && (
            <span className="text-[11px] font-mono text-[var(--fg-muted)]">
              本次检测模式：{netReport.effectiveProxyUrl ? `代理 (${netReport.effectiveProxyUrl})` : '直连'} ·{' '}
              {netReport.results.filter((r) => r.ok).length}/{netReport.results.length} 畅通
            </span>
          )}
        </div>

        {netReport && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            {netReport.results.map((item) => {
              const slow = item.ok && item.latencyMs >= 2000;
              return (
                <div
                  key={item.key}
                  className="p-2.5 rounded-md bg-[var(--bg)] border border-[var(--border)] space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {item.ok ? (
                        <Wifi
                          className={`h-3.5 w-3.5 shrink-0 ${
                            slow ? 'text-amber-500' : 'text-emerald-500'
                          }`}
                        />
                      ) : (
                        <WifiOff className="h-3.5 w-3.5 shrink-0 text-red-500" />
                      )}
                      <span className="font-medium shrink-0">{item.label}</span>
                      <span className="font-mono text-[10px] text-[var(--fg-muted)] truncate">
                        {item.host}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] shrink-0 px-1.5 py-0.5 rounded border ${
                        !item.ok
                          ? 'border-red-500/30 bg-red-500/10 text-red-500'
                          : slow
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-500'
                            : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {item.ok
                        ? `${slow ? '偏慢' : '畅通'} · ${item.latencyMs}ms`
                        : `不可达 (${item.status ?? '超时'})`}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--fg-muted)] leading-snug">
                    {item.chinaDirectNote}
                  </p>
                  {item.error && (
                    <p className="text-[10px] font-mono text-red-500/90 break-all">
                      {item.error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </form>

      {/* 3. Data Integrity & Multi-Source Reconciliation */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              <span>数据精准度与多源交叉对账体检</span>
              {report && (
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500">
                  健康分 {report.overallScore}/100
                </span>
              )}
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              实时请求 npm 官方 <code className="font-mono">last-month</code>、对比 dsh-market 目录 30d 与 GitHub API Star 权威值。
            </p>
          </div>

          <button
            type="button"
            disabled={liveChecking}
            onClick={() => void handleRunLiveReconcile()}
            className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${liveChecking ? 'animate-spin' : ''}`} />
            <span>{liveChecking ? '正在实时核验...' : '执行实时对账核验'}</span>
          </button>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {(report?.projects ?? []).map((p) => (
            <div key={p.projectId} className="py-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{p.projectName}</span>
                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span
                    className={`px-2 py-0.5 rounded border ${
                      p.starVerification.source === 'github_api'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
                        : 'border-[var(--border)] text-[var(--fg-muted)]'
                    }`}
                  >
                    Stars: {p.starVerification.stars !== null ? formatNumber(p.starVerification.stars) : '—'} (
                    {p.starVerification.source})
                  </span>
                  <span className="px-2 py-0.5 rounded border border-[var(--border)] text-[var(--fg-muted)]">
                    补漏日 {p.dataQuality.interpolatedDays30d} · 负增量异常 {p.dataQuality.negativeDeltaDays30d}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {p.npmReconciliation.map((n) => (
                  <div
                    key={n.identifier}
                    className="p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-[11px] flex items-center justify-between"
                  >
                    <span>npm ({n.identifier}) 30d: {formatNumber(n.local30d)}</span>
                    <span className={n.status === 'verified' ? 'text-emerald-500' : 'text-[var(--fg-muted)]'}>
                      {n.officialLastMonth !== null
                        ? `官方 ${formatNumber(n.officialLastMonth)} (偏差 ${n.driftPct}%)`
                        : '点击右上角实时核验'}
                    </span>
                  </div>
                ))}
                {p.dshReconciliation.catalog30d !== null && (
                  <div className="p-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono text-[11px] flex items-center justify-between">
                    <span>dsh-market 目录 30d: {formatNumber(p.dshReconciliation.catalog30d)}</span>
                    <span className="text-emerald-500">
                      本地 npm+mirror {formatNumber(p.dshReconciliation.localNpmAndMirror30d)} (偏差{' '}
                      {p.dshReconciliation.driftPct ?? 0}%)
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 3.5 Private GitHub Gist Cross-Device Config Sync */}
      <section
        id="gist-sync"
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3 scroll-mt-20"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <CloudUpload className="h-4 w-4 text-brand-text" />
              <span>私有 GitHub Gist 跨设备配置同步</span>
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              仅同步项目清单、渠道配置、运营打点、主题配色与实时监控偏好，绝不上传 Token 或 Webhook 密钥。
            </p>
          </div>
          {s?.githubAccount?.scopes.includes('gist') ? (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-500">
              已具备 gist 权限
            </span>
          ) : (
            <button
              type="button"
              onClick={openConnectModal}
              className="h-7 px-2.5 rounded text-[11px] border border-amber-500/30 bg-amber-500/10 text-amber-500 hover:bg-amber-500/20 cursor-pointer"
            >
              授权 gist 权限 →
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={pushingGist || pullingGist}
            onClick={() => void handlePushGist()}
            className="h-8 px-3.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {pushingGist ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudUpload className="h-3.5 w-3.5" />
            )}
            <span>{pushingGist ? '正在推送...' : '推送配置到私有 Gist'}</span>
          </button>

          <button
            type="button"
            disabled={pushingGist || pullingGist}
            onClick={() => void handlePullGist()}
            className="h-8 px-3.5 rounded-md text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {pullingGist ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CloudDownload className="h-3.5 w-3.5" />
            )}
            <span>{pullingGist ? '正在拉取合并...' : '从私有 Gist 合并恢复'}</span>
          </button>

          <input
            type="text"
            value={gistIdOverride}
            onChange={(e) => setGistIdOverride(e.target.value)}
            placeholder="可选：指定 Gist ID（留空自动查找名下配置 Gist）"
            className="flex-1 min-w-[230px] h-8 px-2.5 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
          />
        </div>

        {gistMsg && (
          <div
            className={`rounded-md border px-3 py-2 text-xs ${
              gistMsg.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-500'
                : 'border-red-500/30 bg-red-500/10 text-red-500'
            }`}
          >
            {gistMsg.text}
          </div>
        )}

        {(s?.gistSync?.gistUrl || s?.gistSync?.lastPushedAtMs || s?.gistSync?.lastPulledAtMs) && (
          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[11px] font-mono text-[var(--fg-muted)] flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {s.gistSync.lastPushedAtMs && (
                <span>
                  上次推送：{new Date(s.gistSync.lastPushedAtMs).toLocaleString('zh-CN')}
                </span>
              )}
              {s.gistSync.lastPulledAtMs && (
                <span>
                  上次拉取：{new Date(s.gistSync.lastPulledAtMs).toLocaleString('zh-CN')}
                </span>
              )}
              {s.gistSync.lastSummary && <span>· {s.gistSync.lastSummary}</span>}
            </div>
            {s.gistSync.gistUrl && (
              <a
                href={s.gistSync.gistUrl}
                target="_blank"
                rel="noreferrer"
                className="text-brand-text hover:underline inline-flex items-center gap-1"
              >
                <span>查看私有 Gist</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        )}
      </section>

      {/* 3. Database & Backup */}
      {s && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 text-xs">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Database className="h-4 w-4 text-sky-500" />
              <span>本地数据库与备份</span>
            </h2>
            <p className="font-mono text-[11px] text-[var(--fg-muted)] break-all">
              路径: {s.systemStats.dbPath} ({(s.systemStats.dbSizeBytes / 1024).toFixed(1)} KB)
            </p>
            <p className="font-mono text-[11px] text-[var(--fg-muted)]">
              项目 {s.systemStats.counts.projects} · 目标 {s.systemStats.counts.targets} · 日指标{' '}
              {formatNumber(s.systemStats.counts.dailyMetrics)} · 发版{' '}
              {formatNumber(s.systemStats.counts.releaseEvents)} · Star 快照{' '}
              {formatNumber(s.systemStats.counts.starSnapshots)}
            </p>
          </div>

          <a
            href="/api/settings/backup"
            className="h-8 px-3.5 rounded-md text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出全量 JSON 备份</span>
          </a>
        </div>
      )}

      {/* 4. Immutable Developer Credits & Open-Source IP */}
      <DeveloperCreditsCard variant="card" />
    </div>
  );
}
