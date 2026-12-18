'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogOut,
  Radar,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type {
  AccountDiscoveredProject,
  AccountProjectCategory,
  AccountScanResult,
} from '@/collectors/account-scanner';
import { PLATFORM_COLORS, type PlatformType } from '@/collectors/types';
import type { DeviceFlowPollResult, DeviceFlowStartResult } from '@/lib/github-oauth';
import { formatNumber } from '@/lib/format';
import { type AccountModalTab, useGitHubAccount } from './GitHubAccountProvider';
import { GitHubIcon } from './GitHubIcon';

const GITHUB_NEW_APP_URL = 'https://github.com/settings/applications/new';

function openExternalUrl(url: string) {
  if (typeof window === 'undefined') return;
  if (window.pulsedeckDesktop?.openExternal) {
    void window.pulsedeckDesktop.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

interface GitHubConnectModalProps {
  open: boolean;
  activeTab: AccountModalTab;
  onTabChange: (tab: AccountModalTab) => void;
  onClose: () => void;
}

export function GitHubConnectModal({
  open,
  activeTab,
  onTabChange,
  onClose,
}: GitHubConnectModalProps) {
  if (!open) return null;

  return (
    <GitHubConnectModalInner
      activeTab={activeTab}
      onTabChange={onTabChange}
      onClose={onClose}
    />
  );
}

type CategoryFilter = 'all' | AccountProjectCategory;

interface ImportProgressState {
  phase: 'importing' | 'syncing' | 'done';
  currentIndex: number;
  totalProjects: number;
  currentName: string;
  projectsCreated: number;
  targetsAdded: number;
  importedProjects: Array<{
    id: string;
    slug: string;
    name: string;
    mode: 'new' | 'append';
    targetsAdded: number;
    syncStatus?: 'ok' | 'error';
  }>;
}

function GitHubConnectModalInner({
  activeTab,
  onTabChange,
  onClose,
}: Omit<GitHubConnectModalProps, 'open'>) {
  const queryClient = useQueryClient();
  const { status, refreshStatus, disconnect } = useGitHubAccount();

  // Client ID & Device Flow state
  const [clientIdDraft, setClientIdDraft] = useState<string | null>(null);
  const [editingClientId, setEditingClientId] = useState(false);
  const [savingClientId, setSavingClientId] = useState(false);
  const [includePrivateRepos, setIncludePrivateRepos] = useState(false);
  const [includePublicRepoTraffic, setIncludePublicRepoTraffic] = useState(true);
  const [includeGist, setIncludeGist] = useState(true);
  const [startingFlow, setStartingFlow] = useState(false);
  const [deviceFlow, setDeviceFlow] = useState<DeviceFlowStartResult | null>(null);
  const [flowDeadlineMs, setFlowDeadlineMs] = useState<number>(0);
  const [remainingSec, setRemainingSec] = useState<number>(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccessMsg, setAuthSuccessMsg] = useState<string | null>(null);
  const [reauthorizing, setReauthorizing] = useState(false);

  // Scanner state
  const [npmUserDraft, setNpmUserDraft] = useState<string | null>(null);
  const [vscodePubDraft, setVscodePubDraft] = useState<string | null>(null);
  const [openvsxNsDraft, setOpenvsxNsDraft] = useState<string | null>(null);
  const [scanIncludeOrgs, setScanIncludeOrgs] = useState(true);
  const [scanIncludePrivate, setScanIncludePrivate] = useState(false);
  const [scanIncludeArchived, setScanIncludeArchived] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<AccountScanResult | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('recommended');
  const [scanSortBy, setScanSortBy] = useState<
    'recommended' | 'stars' | 'channels' | 'pushed' | 'name'
  >('recommended');
  const [keyword, setKeyword] = useState('');
  const [selectedTargetsByProj, setSelectedTargetsByProj] = useState<Record<string, Set<string>>>(
    {}
  );
  const [runBackfill, setRunBackfill] = useState(true);
  const [importState, setImportState] = useState<ImportProgressState | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const effectiveClientId = clientIdDraft ?? status?.clientId ?? '';
  const hasRepoScope = Boolean(status?.profile?.scopes?.includes('repo'));
  const hasPublicRepoScope = Boolean(status?.profile?.scopes?.includes('public_repo'));
  const hasGistScope = Boolean(status?.profile?.scopes?.includes('gist'));

  const effectiveNpmUser =
    npmUserDraft ?? status?.handles?.npmUsername ?? status?.profile?.login ?? '';
  const effectiveVscodePub = vscodePubDraft ?? status?.handles?.vscodePublisher ?? '';
  const effectiveOpenvsxNs = openvsxNsDraft ?? status?.handles?.openvsxNamespace ?? '';

  // Countdown timer for active Device Flow
  useEffect(() => {
    if (!deviceFlow || !flowDeadlineMs) return;
    const id = setInterval(() => {
      const secs = Math.max(0, Math.round((flowDeadlineMs - Date.now()) / 1000));
      setRemainingSec(secs);
    }, 1000);
    return () => clearInterval(id);
  }, [deviceFlow, flowDeadlineMs]);

  // Automatic Device Flow polling loop
  useEffect(() => {
    if (!deviceFlow) return;
    let cancelled = false;
    let currentIntervalMs = Math.max(5, deviceFlow.interval) * 1000;

    async function pollOnce() {
      if (cancelled || !deviceFlow) return;
      try {
        const res = await fetch('/api/github/auth/device/poll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceCode: deviceFlow.deviceCode,
            clientId: effectiveClientId || undefined,
          }),
        });
        const data = (await res.json()) as DeviceFlowPollResult;
        if (cancelled) return;

        if (data.status === 'authorized') {
          setDeviceFlow(null);
          setReauthorizing(false);
          setAuthError(null);
          setAuthSuccessMsg(`已成功连接 GitHub 账号 @${data.profile.login}`);
          await refreshStatus();
          return;
        }
        if (data.status === 'expired' || data.status === 'denied' || data.status === 'error') {
          setDeviceFlow(null);
          setAuthError(data.message);
          return;
        }
        if (data.status === 'slow_down') {
          currentIntervalMs = Math.max(10, data.interval) * 1000;
        }
      } catch {
        // Retry on transient network hiccup
      }

      if (!cancelled) {
        pollTimerRef.current = setTimeout(() => {
          void pollOnce();
        }, currentIntervalMs);
      }
    }

    pollTimerRef.current = setTimeout(() => {
      void pollOnce();
    }, currentIntervalMs);

    return () => {
      cancelled = true;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [deviceFlow, effectiveClientId, refreshStatus]);

  async function handleSaveClientId(e: React.FormEvent) {
    e.preventDefault();
    setSavingClientId(true);
    setAuthError(null);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ githubOAuthClientId: effectiveClientId.trim() }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setAuthError(json.error || '保存 Client ID 失败');
        return;
      }
      setClientIdDraft(null);
      setEditingClientId(false);
      await refreshStatus();
    } finally {
      setSavingClientId(false);
    }
  }

  async function handleStartDeviceFlow() {
    setStartingFlow(true);
    setAuthError(null);
    setAuthSuccessMsg(null);
    try {
      const res = await fetch('/api/github/auth/device/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          includePrivateRepos,
          includePublicRepoTraffic: includePrivateRepos ? false : includePublicRepoTraffic,
          includeGist,
          clientId: effectiveClientId.trim() || undefined,
        }),
      });
      const json = (await res.json()) as DeviceFlowStartResult & { error?: string };
      if (!res.ok) {
        setAuthError(json.error || '启动 GitHub Device Flow 失败');
        return;
      }
      setDeviceFlow(json);
      setFlowDeadlineMs(Date.now() + json.expiresIn * 1000);
      setRemainingSec(json.expiresIn);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : '网络请求失败');
    } finally {
      setStartingFlow(false);
    }
  }

  async function handleCopyAndOpenGitHub() {
    if (!deviceFlow) return;
    try {
      await navigator.clipboard.writeText(deviceFlow.userCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    } catch {
      // clipboard unavailable
    }
    openExternalUrl(deviceFlow.verificationUri);
  }

  async function handleRunAccountScan(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setScanning(true);
    setScanError(null);
    setImportState(null);
    try {
      const res = await fetch('/api/discover/account', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          includePrivateRepos: scanIncludePrivate && hasRepoScope,
          includeOrgs: scanIncludeOrgs,
          includeArchived: scanIncludeArchived,
          npmUsername: effectiveNpmUser,
          vscodePublisher: effectiveVscodePub,
          openvsxNamespace: effectiveOpenvsxNs,
        }),
      });
      const json = (await res.json()) as AccountScanResult & { error?: string };
      if (!res.ok) {
        setScanError(json.error || '扫描失败');
        return;
      }

      setScanResult(json);

      // Default select all recommended & append_targets unmonitored channels
      const initialSel: Record<string, Set<string>> = {};
      for (const proj of json.projects) {
        if (proj.category === 'recommended' || proj.category === 'append_targets') {
          const keys = proj.targets
            .filter((t) => !t.alreadyMonitored)
            .map((t) => `${t.platform}:${t.identifier}`);
          if (keys.length > 0) {
            initialSel[proj.key] = new Set(keys);
          }
        }
      }
      setSelectedTargetsByProj(initialSel);

      if (json.stats.recommendedCount > 0) {
        setCategoryFilter('recommended');
      } else if (json.stats.appendCount > 0) {
        setCategoryFilter('append_targets');
      } else {
        setCategoryFilter('all');
      }

      await refreshStatus();
    } catch (err) {
      setScanError(err instanceof Error ? err.message : '扫描请求失败');
    } finally {
      setScanning(false);
    }
  }

  const filteredProjects = useMemo(() => {
    if (!scanResult) return [];
    const q = keyword.trim().toLowerCase();
    const list = scanResult.projects.filter((p) => {
      if (categoryFilter !== 'all' && p.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.repoSlug ?? '').toLowerCase().includes(q) ||
        p.targets.some((t) => t.identifier.toLowerCase().includes(q))
      );
    });

    if (scanSortBy === 'recommended') return list;

    return [...list].sort((a, b) => {
      switch (scanSortBy) {
        case 'stars':
          return b.stars - a.stars || b.targets.length - a.targets.length;
        case 'channels':
          return b.targets.length - a.targets.length || b.stars - a.stars;
        case 'pushed':
          return (b.pushedAt ?? '').localeCompare(a.pushedAt ?? '');
        case 'name':
          return a.name.localeCompare(b.name, 'zh-CN');
        default:
          return 0;
      }
    });
  }, [scanResult, categoryFilter, keyword, scanSortBy]);

  function toggleTarget(projKey: string, targetKey: string) {
    setSelectedTargetsByProj((prev) => {
      const next = { ...prev };
      const set = new Set(next[projKey] ?? []);
      if (set.has(targetKey)) set.delete(targetKey);
      else set.add(targetKey);
      if (set.size === 0) delete next[projKey];
      else next[projKey] = set;
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedTargetsByProj((prev) => {
      const next = { ...prev };
      for (const proj of filteredProjects) {
        const selectable = proj.targets
          .filter((t) => !t.alreadyMonitored)
          .map((t) => `${t.platform}:${t.identifier}`);
        if (selectable.length > 0) {
          next[proj.key] = new Set(selectable);
        }
      }
      return next;
    });
  }

  function clearAllSelection() {
    setSelectedTargetsByProj({});
  }

  const selectionSummary = useMemo(() => {
    if (!scanResult) return { projectCount: 0, targetCount: 0, items: [] as AccountDiscoveredProject[] };
    const items: AccountDiscoveredProject[] = [];
    let targetCount = 0;
    for (const proj of scanResult.projects) {
      const set = selectedTargetsByProj[proj.key];
      if (!set || set.size === 0) continue;
      items.push(proj);
      targetCount += set.size;
    }
    return { projectCount: items.length, targetCount, items };
  }, [scanResult, selectedTargetsByProj]);

  async function handleBatchImport() {
    if (selectionSummary.projectCount === 0) return;
    setScanError(null);

    const payloadItems = selectionSummary.items.map((proj) => {
      const set = selectedTargetsByProj[proj.key] ?? new Set<string>();
      const chosenTargets = proj.targets.filter((t) =>
        set.has(`${t.platform}:${t.identifier}`)
      );
      return {
        mode: proj.existingProject ? ('append' as const) : ('new' as const),
        projectId: proj.existingProject?.id,
        name: proj.name,
        slug: proj.slug,
        description: proj.description,
        repoUrl: proj.repoUrl,
        homepageUrl: proj.homepageUrl,
        iconUrl: proj.iconUrl,
        targets: chosenTargets.map((t) => ({
          platform: t.platform,
          identifier: t.identifier,
          displayName: t.displayName,
          countsTowardTotal: t.countsTowardTotal,
          latestVersion: t.latestVersion,
          externalUrl: t.externalUrl,
          iconUrl: t.iconUrl,
        })),
      };
    });

    setImportState({
      phase: 'importing',
      currentIndex: 0,
      totalProjects: payloadItems.length,
      currentName: '批量写入数据库...',
      projectsCreated: 0,
      targetsAdded: 0,
      importedProjects: [],
    });

    try {
      const res = await fetch('/api/projects/batch-import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payloadItems }),
      });
      const json = (await res.json()) as {
        importedProjects?: ImportProgressState['importedProjects'];
        totalProjectsCreated?: number;
        totalTargetsAdded?: number;
        error?: string;
      };
      if (!res.ok || !json.importedProjects) {
        setImportState(null);
        setScanError(json.error || '批量导入失败');
        return;
      }

      const imported = [...json.importedProjects];

      if (runBackfill) {
        for (let i = 0; i < imported.length; i++) {
          const item = imported[i];
          setImportState({
            phase: 'syncing',
            currentIndex: i + 1,
            totalProjects: imported.length,
            currentName: item.name,
            projectsCreated: json.totalProjectsCreated ?? 0,
            targetsAdded: json.totalTargetsAdded ?? 0,
            importedProjects: [...imported],
          });

          try {
            const syncRes = await fetch('/api/sync/trigger', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ projectId: item.id, backfill: true }),
            });
            imported[i] = { ...item, syncStatus: syncRes.ok ? 'ok' : 'error' };
          } catch {
            imported[i] = { ...item, syncStatus: 'error' };
          }
        }
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['overview'] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-projects'] }),
        refreshStatus(),
      ]);

      setImportState({
        phase: 'done',
        currentIndex: imported.length,
        totalProjects: imported.length,
        currentName: '',
        projectsCreated: json.totalProjectsCreated ?? 0,
        targetsAdded: json.totalTargetsAdded ?? 0,
        importedProjects: imported,
      });
    } catch (err) {
      setImportState(null);
      setScanError(err instanceof Error ? err.message : '导入过程发生异常');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="GitHub 账号连接与资产自动扫描"
    >
      <div className="w-full max-w-3xl rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl flex flex-col max-h-[90vh]">
        {/* Header & Tabs */}
        <div className="px-5 pt-4 pb-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <GitHubIcon className="h-4 w-4 text-brand-text" />
            <h2 className="text-sm font-semibold">GitHub 账号连接与多渠道自动发现</h2>
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-muted)]">
              v0.4
            </span>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => onTabChange('connect')}
                className={`px-2.5 py-1 rounded transition-colors cursor-pointer ${
                  activeTab === 'connect'
                    ? 'bg-brand text-brand-fg font-medium'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                GitHub 账号连接
              </button>
              <button
                type="button"
                onClick={() => onTabChange('scanner')}
                className={`px-2.5 py-1 rounded transition-colors inline-flex items-center gap-1 cursor-pointer ${
                  activeTab === 'scanner'
                    ? 'bg-brand text-brand-fg font-medium'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Radar className="h-3 w-3" />
                <span>扫描我的项目</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="关闭弹窗"
              className="text-[var(--fg-muted)] hover:text-[var(--fg)] p-1 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4">
          {activeTab === 'connect' ? (
            <div className="space-y-4">
              {authSuccessMsg && (
                <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-500">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{authSuccessMsg}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onTabChange('scanner')}
                    className="px-2.5 py-1 rounded bg-emerald-500 text-white font-medium text-[11px] cursor-pointer"
                  >
                    立即扫描我的项目 →
                  </button>
                </div>
              )}

              {authError && (
                <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                  {authError}
                </div>
              )}

              {/* Connected Profile View */}
              {status?.connected && status.profile && !reauthorizing && !deviceFlow ? (
                <div className="space-y-4">
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {status.profile.avatarUrl ? (
                        <Image
                          src={status.profile.avatarUrl}
                          alt={status.profile.login}
                          width={44}
                          height={44}
                          unoptimized
                          className="h-11 w-11 rounded-full border border-[var(--border)]"
                        />
                      ) : (
                        <div className="h-11 w-11 rounded-full bg-[var(--surface-muted)] flex items-center justify-center">
                          <GitHubIcon className="h-5 w-5" />
                        </div>
                      )}
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">
                            {status.profile.name || status.profile.login}
                          </span>
                          <span className="text-xs font-mono text-[var(--fg-muted)]">
                            @{status.profile.login}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500">
                            Device Flow 已授权
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                          {status.profile.scopes.map((sc) => (
                            <span
                              key={sc}
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]"
                            >
                              {sc}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onTabChange('scanner')}
                        className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Radar className="h-3.5 w-3.5" />
                        <span>前往扫描我的项目</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIncludePrivateRepos(hasRepoScope);
                          setIncludePublicRepoTraffic(hasPublicRepoScope || hasRepoScope || true);
                          setIncludeGist(hasGistScope);
                          setReauthorizing(true);
                        }}
                        className="h-8 px-2.5 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        重新授权调整权限
                      </button>
                      <button
                        type="button"
                        onClick={() => void disconnect()}
                        className="h-8 px-2.5 rounded-md text-xs border border-red-500/30 text-red-500 hover:bg-red-500/10 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>断开连接</span>
                      </button>
                    </div>
                  </div>

                  {status.rateLimit && (
                    <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between font-mono text-[11px] text-[var(--fg-muted)]">
                        <span>
                          GitHub API 配额：{status.rateLimit.remaining} / {status.rateLimit.limit}
                        </span>
                        <span>
                          重置于 {new Date(status.rateLimit.resetAtMs).toLocaleTimeString('zh-CN')}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[var(--surface-muted)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{
                            width: `${Math.round(
                              (status.rateLimit.remaining / Math.max(1, status.rateLimit.limit)) *
                                100
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="text-xs text-[var(--fg-muted)] rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 leading-relaxed">
                    提示：npm / npmmirror / VS Code Marketplace / Open VSX 均使用公开免登录接口，无需额外登录 npm 账号，直接切换到「扫描我的项目」即可一键识别全渠道资产。
                  </div>
                </div>
              ) : deviceFlow ? (
                /* Active Device Flow Waiting Card */
                <div className="rounded-lg border border-brand-border bg-brand-soft/30 p-5 space-y-4 text-center">
                  <div className="space-y-1">
                    <div className="text-xs font-medium text-brand-text">
                      第 2 步：在 GitHub 浏览器页面输入下方 8 位授权码
                    </div>
                    <div className="text-3xl font-mono font-bold tracking-[0.22em] py-3 px-5 inline-block rounded-md border border-[var(--border)] bg-[var(--surface)] select-all">
                      {deviceFlow.userCode}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyAndOpenGitHub()}
                      className="h-9 px-4 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedCode ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {copiedCode ? '已复制授权码，正打开 GitHub...' : '复制授权码并打开 GitHub'}
                      </span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeviceFlow(null);
                        setReauthorizing(false);
                      }}
                      className="h-9 px-3 rounded-md text-xs border border-[var(--border)] bg-[var(--surface)] cursor-pointer"
                    >
                      取消等待
                    </button>
                  </div>

                  <div className="flex items-center justify-center gap-2 text-xs text-[var(--fg-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-text" />
                    <span>
                      正在自动等待你完成授权确认...（剩余 {Math.floor(remainingSec / 60)} 分{' '}
                      {remainingSec % 60} 秒）
                    </span>
                  </div>
                </div>
              ) : (
                /* Setup Client ID + Scope Selection */
                <div className="space-y-4">
                  {(!status?.clientIdConfigured || editingClientId) && (
                    <form
                      onSubmit={handleSaveClientId}
                      className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold flex items-center gap-1.5 text-amber-500">
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>首次使用需绑定 GitHub OAuth App Client ID（无需 Secret）</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openExternalUrl(GITHUB_NEW_APP_URL)}
                          className="text-[11px] font-medium text-brand-text hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>前往 GitHub 创建 OAuth App</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </div>

                      <ol className="text-[11px] text-[var(--fg-muted)] space-y-1 list-decimal list-inside">
                        <li>
                          点击右上角打开 <code className="font-mono">github.com/settings/applications/new</code>，名称填{' '}
                          <code className="font-mono">PulseDeck</code>，回调填{' '}
                          <code className="font-mono">http://localhost:3000/settings</code>。
                        </li>
                        <li>
                          创建后在应用设置页<strong>务必勾选 Enable Device Flow</strong> 并保存。
                        </li>
                        <li>复制页面顶部的公开 Client ID 粘贴到下方即可（不需要 Client Secret）。</li>
                      </ol>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={effectiveClientId}
                          onChange={(e) => setClientIdDraft(e.target.value)}
                          placeholder="例如 Ov23liXXXXXXXXXXXXXX"
                          className="flex-1 min-w-[220px] h-8 px-2.5 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
                        />
                        <button
                          type="submit"
                          disabled={savingClientId || !effectiveClientId.trim()}
                          className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 cursor-pointer"
                        >
                          {savingClientId ? '保存中...' : '保存 Client ID'}
                        </button>
                        {status?.clientIdConfigured && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingClientId(false);
                              setClientIdDraft(null);
                            }}
                            className="h-8 px-2.5 rounded-md text-xs border border-[var(--border)] cursor-pointer"
                          >
                            取消
                          </button>
                        )}
                      </div>
                    </form>
                  )}

                  {status?.clientIdConfigured && !editingClientId && (
                    <div className="flex items-center justify-between text-xs px-3 py-2 rounded-md border border-[var(--border)] bg-[var(--bg)]">
                      <span className="text-[var(--fg-muted)] font-mono">
                        OAuth Client ID: {status.clientIdMasked} ({status.clientIdSource})
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingClientId(true)}
                        className="text-[11px] text-brand-text hover:underline cursor-pointer"
                      >
                        修改 Client ID
                      </button>
                    </div>
                  )}

                  <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-4 space-y-2.5">
                    <div className="text-xs font-semibold flex items-center gap-1.5">
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                      <span>选择授权权限范围（最小权限原则）</span>
                    </div>

                    <label className="flex items-start gap-2 text-xs opacity-90">
                      <input type="checkbox" checked disabled className="mt-0.5" />
                      <span>
                        <code className="font-mono font-medium">read:user</code>（必选）— 读取账号基础信息、扫描公开仓库列表并将 API 配额从 60/h 提升至 5,000/h
                      </span>
                    </label>

                    <label className="flex items-start gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includePrivateRepos || includePublicRepoTraffic}
                        disabled={includePrivateRepos}
                        onChange={(e) => setIncludePublicRepoTraffic(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <code className="font-mono font-medium">public_repo</code>（推荐 · 真实度审计）— 读取你名下公开仓库的 GitHub Traffic 独立访客与独立克隆人数（不访问私有仓库）
                      </span>
                    </label>

                    <label className="flex items-start gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includePrivateRepos}
                        onChange={(e) => setIncludePrivateRepos(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <code className="font-mono font-medium">repo</code>（可选）— 仅当需要同时扫描私有仓库及读取私有仓库 Traffic 时勾选
                      </span>
                    </label>

                    <label className="flex items-start gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeGist}
                        onChange={(e) => setIncludeGist(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        <code className="font-mono font-medium">gist</code>（推荐）— 允许把项目清单、打点与偏好设置同步到你名下的私有 Gist
                      </span>
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {reauthorizing ? (
                      <button
                        type="button"
                        onClick={() => setReauthorizing(false)}
                        className="h-9 px-3 rounded-md text-xs border border-[var(--border)] cursor-pointer"
                      >
                        返回当前账号
                      </button>
                    ) : (
                      <span className="text-[11px] text-[var(--fg-muted)]">
                        令牌仅保存在本地 SQLite，不会上传至任何第三方服务器。
                      </span>
                    )}

                    <button
                      type="button"
                      disabled={startingFlow || !effectiveClientId.trim()}
                      onClick={() => void handleStartDeviceFlow()}
                      className="h-9 px-4 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {startingFlow ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <GitHubIcon className="h-3.5 w-3.5" />
                      )}
                      <span>{startingFlow ? '正在生成授权码...' : '开始 GitHub 设备授权'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Tab 2: Account Asset Scanner */
            <div className="space-y-4">
              {importState ? (
                <div className="space-y-4 py-2">
                  {importState.phase === 'done' ? (
                    <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center gap-2 text-xs text-emerald-500">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        批量导入完成！新建 {importState.projectsCreated} 个项目，新增{' '}
                        {importState.targetsAdded} 个监控渠道。
                      </span>
                    </div>
                  ) : (
                    <div className="rounded-md border border-brand-border bg-brand-soft/40 p-3 flex items-center gap-2 text-xs text-brand-text">
                      <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                      <span>
                        {importState.phase === 'importing'
                          ? '正在写入项目与渠道...'
                          : `正在执行历史回溯 (${importState.currentIndex}/${importState.totalProjects}): ${importState.currentName}`}
                      </span>
                    </div>
                  )}

                  <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
                    {importState.importedProjects.map((p) => (
                      <div
                        key={p.id}
                        className="px-3 py-2 flex items-center justify-between text-xs gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-medium truncate">{p.name}</span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-muted)]">
                            {p.mode === 'new' ? '新建' : '追加'} +{p.targetsAdded} 渠道
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {p.syncStatus === 'ok' && (
                            <span className="text-[11px] text-emerald-500 font-mono">回溯完成</span>
                          )}
                          {p.syncStatus === 'error' && (
                            <span className="text-[11px] text-amber-500 font-mono">部分待重试</span>
                          )}
                          <Link
                            href={`/projects/${encodeURIComponent(p.slug)}`}
                            onClick={onClose}
                            className="text-brand-text hover:underline inline-flex items-center gap-1"
                          >
                            <span>查看面板</span>
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>

                  {importState.phase === 'done' && (
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setImportState(null)}
                        className="h-8 px-3 rounded-md text-xs border border-[var(--border)] cursor-pointer"
                      >
                        继续扫描
                      </button>
                      <button
                        type="button"
                        onClick={onClose}
                        className="h-8 px-4 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer"
                      >
                        完成关闭
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <form
                    onSubmit={handleRunAccountScan}
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-medium">
                        {status?.connected && status.profile ? (
                          <span className="inline-flex items-center gap-1.5">
                            <GitHubIcon className="h-3.5 w-3.5 text-emerald-500" />
                            <span>已连接 @{status.profile.login} · 自动合并公开作者反查（无需登录 npm）</span>
                          </span>
                        ) : (
                          <span className="text-amber-500">
                            未连接 GitHub 账号：可先去左侧连接 GitHub，或直接填下方公开作者名扫描
                          </span>
                        )}
                      </div>
                      {!status?.connected && (
                        <button
                          type="button"
                          onClick={() => onTabChange('connect')}
                          className="text-[11px] text-brand-text hover:underline cursor-pointer"
                        >
                          去连接 GitHub →
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[var(--fg-muted)]">
                          npm 公开作者名（免登录）
                        </label>
                        <input
                          type="text"
                          value={effectiveNpmUser}
                          onChange={(e) => setNpmUserDraft(e.target.value)}
                          placeholder="默认同 GitHub 用户名"
                          className="w-full h-8 px-2.5 rounded text-xs font-mono bg-[var(--surface)] border border-[var(--border)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[var(--fg-muted)]">
                          VS Code Publisher（可选）
                        </label>
                        <input
                          type="text"
                          value={effectiveVscodePub}
                          onChange={(e) => setVscodePubDraft(e.target.value)}
                          placeholder="例如 ms-vscode"
                          className="w-full h-8 px-2.5 rounded text-xs font-mono bg-[var(--surface)] border border-[var(--border)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[var(--fg-muted)]">
                          Open VSX Namespace（可选）
                        </label>
                        <input
                          type="text"
                          value={effectiveOpenvsxNs}
                          onChange={(e) => setOpenvsxNsDraft(e.target.value)}
                          placeholder="例如 redhat"
                          className="w-full h-8 px-2.5 rounded text-xs font-mono bg-[var(--surface)] border border-[var(--border)]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--fg-muted)]">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={scanIncludeOrgs}
                            onChange={(e) => setScanIncludeOrgs(e.target.checked)}
                          />
                          <span>包含组织仓库</span>
                        </label>
                        <label
                          className={`inline-flex items-center gap-1.5 ${
                            hasRepoScope ? 'cursor-pointer' : 'opacity-50 cursor-not-allowed'
                          }`}
                          title={hasRepoScope ? '' : '需在授权时勾选 repo 权限'}
                        >
                          <input
                            type="checkbox"
                            disabled={!hasRepoScope}
                            checked={scanIncludePrivate && hasRepoScope}
                            onChange={(e) => setScanIncludePrivate(e.target.checked)}
                          />
                          <span>包含私有仓库{!hasRepoScope ? ' (需 repo 权限)' : ''}</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={scanIncludeArchived}
                            onChange={(e) => setScanIncludeArchived(e.target.checked)}
                          />
                          <span>包含已归档</span>
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={scanning}
                        className="h-8 px-3.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {scanning ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>{scanning ? '正在联合扫描...' : '扫描我的多渠道资产'}</span>
                      </button>
                    </div>
                  </form>

                  {scanError && (
                    <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-500">
                      {scanError}
                    </div>
                  )}

                  {scanResult && (
                    <div className="space-y-3">
                      {scanResult.warnings.length > 0 && (
                        <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-500 space-y-0.5">
                          {scanResult.warnings.map((w, idx) => (
                            <div key={idx}>{w}</div>
                          ))}
                        </div>
                      )}

                      {/* Filter & Search Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1 text-[11px]">
                          {(
                            [
                              ['recommended', `推荐导入 (${scanResult.stats.recommendedCount})`],
                              ['append_targets', `新渠道追加 (${scanResult.stats.appendCount})`],
                              ['github_only', `仅仓库 (${scanResult.stats.githubOnlyCount})`],
                              ['all', `全部 (${scanResult.projects.length})`],
                            ] as Array<[CategoryFilter, string]>
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setCategoryFilter(key)}
                              className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                                categoryFilter === key
                                  ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            aria-label="扫描结果排序"
                            value={scanSortBy}
                            onChange={(e) =>
                              setScanSortBy(
                                e.target.value as
                                  | 'recommended'
                                  | 'stars'
                                  | 'channels'
                                  | 'pushed'
                                  | 'name'
                              )
                            }
                            className="h-7 px-2 rounded text-[11px] bg-[var(--bg)] border border-[var(--border)]"
                          >
                            <option value="recommended">智能推荐优先</option>
                            <option value="stars">GitHub Stars 从高到低</option>
                            <option value="channels">发现渠道数从多到少</option>
                            <option value="pushed">最近活跃更新</option>
                            <option value="name">仓库名称 A-Z</option>
                          </select>
                          <div className="relative">
                            <Search className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
                            <input
                              type="text"
                              value={keyword}
                              onChange={(e) => setKeyword(e.target.value)}
                              placeholder="筛选名称或包名..."
                              className="h-7 pl-6 pr-2 rounded text-[11px] bg-[var(--bg)] border border-[var(--border)] w-36"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={selectAllVisible}
                            className="h-7 px-2 rounded text-[11px] border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            全选当前
                          </button>
                          <button
                            type="button"
                            onClick={clearAllSelection}
                            className="h-7 px-2 rounded text-[11px] border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            清空
                          </button>
                        </div>
                      </div>

                      {/* Project List */}
                      {filteredProjects.length === 0 ? (
                        <div className="py-8 text-center text-xs text-[var(--fg-muted)] border border-dashed border-[var(--border)] rounded-md">
                          当前分组下没有匹配的项目
                        </div>
                      ) : (
                        <div className="space-y-2.5 max-h-[320px] overflow-y-auto pr-1">
                          {filteredProjects.map((proj) => {
                            const projSel = selectedTargetsByProj[proj.key];
                            return (
                              <div
                                key={proj.key}
                                className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="font-semibold text-xs truncate">
                                      {proj.name}
                                    </span>
                                    {proj.repoSlug && (
                                      <span className="text-[11px] font-mono text-[var(--fg-muted)] truncate">
                                        {proj.repoSlug}
                                      </span>
                                    )}
                                    {proj.stars > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-[11px] font-mono text-amber-500">
                                        <Star className="h-3 w-3" />
                                        {formatNumber(proj.stars)}
                                      </span>
                                    )}
                                    {proj.existingProject ? (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-500 font-mono">
                                        已有项目 · 可追加
                                      </span>
                                    ) : proj.targets.some((t) => t.isNewSinceLastScan) ? (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-mono">
                                        新发现
                                      </span>
                                    ) : null}
                                  </div>

                                  {proj.dshCatalogMatch && (
                                    <span className="text-[10px] font-mono text-emerald-500">
                                      dsh-market #{proj.dshCatalogMatch.marketRank ?? '—'}
                                    </span>
                                  )}
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                  {proj.targets.map((t) => {
                                    const tk = `${t.platform}:${t.identifier}`;
                                    const checked = Boolean(projSel?.has(tk));
                                    const color =
                                      PLATFORM_COLORS[t.platform as PlatformType] ?? '#10B981';
                                    return (
                                      <label
                                        key={tk}
                                        className={`flex items-start gap-2 p-2 rounded border text-[11px] ${
                                          t.alreadyMonitored
                                            ? 'opacity-60 border-[var(--border)] cursor-not-allowed'
                                            : checked
                                              ? 'border-brand-border bg-brand-soft/40 cursor-pointer'
                                              : 'border-[var(--border)] bg-[var(--surface)] cursor-pointer'
                                        }`}
                                      >
                                        <input
                                          type="checkbox"
                                          disabled={t.alreadyMonitored}
                                          checked={t.alreadyMonitored ? false : checked}
                                          onChange={() => toggleTarget(proj.key, tk)}
                                          className="mt-0.5"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span
                                              className="w-1.5 h-1.5 rounded-full shrink-0"
                                              style={{ backgroundColor: color }}
                                            />
                                            <span className="font-mono font-medium truncate">
                                              {t.displayName}
                                            </span>
                                            {t.alreadyMonitored && (
                                              <span className="text-[10px] px-1 rounded bg-emerald-500/15 text-emerald-500 font-mono">
                                                已在监控中
                                              </span>
                                            )}
                                            {!t.countsTowardTotal && (
                                              <span className="text-[10px] px-1 rounded border border-[var(--border)] text-[var(--fg-muted)]">
                                                防重对账
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[10px] text-[var(--fg-muted)] truncate mt-0.5">
                                            {t.previewNote}
                                          </div>
                                        </div>
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Batch Import Action Footer */}
                      <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-3">
                        <label className="inline-flex items-center gap-2 text-xs text-[var(--fg-muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={runBackfill}
                            onChange={(e) => setRunBackfill(e.target.checked)}
                          />
                          <span>导入后立即执行历史回溯（拉取 npm / npmmirror / Stars 历史）</span>
                        </label>

                        <button
                          type="button"
                          disabled={selectionSummary.targetCount === 0}
                          onClick={() => void handleBatchImport()}
                          className="h-8 px-4 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>
                            批量导入已选 ({selectionSummary.projectCount} 个项目 ·{' '}
                            {selectionSummary.targetCount} 个渠道)
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
