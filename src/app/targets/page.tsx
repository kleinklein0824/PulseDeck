'use client';

import React, { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  FolderPlus,
  History,
  Layers,
  Link2,
  Loader2,
  Pencil,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '@/lib/format';
import {
  OBJECT_TYPE_LABELS,
  OBJECT_TYPE_ORDER,
  type ProjectGrade,
  type ProjectObjectType,
} from '@/lib/project-ranking';
import { useGitHubAccount } from '@/components/account/GitHubAccountProvider';
import { GitHubIcon } from '@/components/account/GitHubIcon';
import { AdminAuthGate } from '@/components/targets/AdminAuthGate';
import { SmartDiscoveryModal } from '@/components/targets/SmartDiscoveryModal';

interface TargetItem {
  id: string;
  projectId: string;
  platform: string;
  identifier: string;
  displayName: string;
  countsTowardTotal: boolean;
  latestVersion: string | null;
  latestCumulative: number;
  enabled: boolean;
  lastSyncedAt: string | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
}

interface ProjectWithTargets {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  repoUrl: string | null;
  sortOrder: number;
  isPinned?: boolean;
  totalCumulative: number;
  last7dDownloads?: number;
  stars?: number;
  forks?: number;
  platforms?: string[];
  primaryObjectType?: ProjectObjectType;
  targetCount?: number;
  grade?: ProjectGrade;
  targets: TargetItem[];
}

type TargetsSortMode =
  | 'default'
  | 'downloads'
  | 'stars'
  | 'channels'
  | 'object_type'
  | 'name';

export default function TargetsPage() {
  return (
    <AdminAuthGate
      title="项目管理与监控目标配置"
      description="需要解锁管理员口令才能添加项目、自动发现插件渠道或触发历史数据回溯。"
    >
      <Suspense fallback={<div className="py-12 text-center text-xs text-[var(--fg-muted)]">加载配置...</div>}>
        <TargetsManager />
      </Suspense>
    </AdminAuthGate>
  );
}

function TargetsManager() {
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { status: ghStatus, openConnectModal, openScannerModal } = useGitHubAccount();
  const [discoverOpen, setDiscoverOpen] = useState(() => searchParams.get('discover') === '1');
  const [discoverTargetProjectId, setDiscoverTargetProjectId] = useState<string | undefined>(
    undefined
  );
  const [editingProjId, setEditingProjId] = useState<string | null>(null);
  const [editProjName, setEditProjName] = useState('');
  const [editProjRepo, setEditProjRepo] = useState('');
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  // Manual add target form state
  const [addTargetProjectId, setAddTargetProjectId] = useState<string | null>(null);
  const [platform, setPlatform] = useState('npm');
  const [identifier, setIdentifier] = useState('');
  const [validating, setValidating] = useState(false);
  const [validatedMeta, setValidatedMeta] = useState<{
    displayName: string;
    countsTowardTotal: boolean;
    latestVersion?: string;
    externalUrl?: string;
    iconUrl?: string;
  } | null>(null);
  const [validateError, setValidateError] = useState<string | null>(null);

  // Quick new empty project form
  const [newProjName, setNewProjName] = useState('');
  const [newProjSlug, setNewProjSlug] = useState('');
  const [showNewProj, setShowNewProj] = useState(false);
  const [sortMode, setSortMode] = useState<TargetsSortMode>('default');
  const [objectFilter, setObjectFilter] = useState<'all' | ProjectObjectType>('all');
  const [searchKeyword, setSearchKeyword] = useState('');

  const projQuery = useQuery<{ projects: ProjectWithTargets[] }>({
    queryKey: ['admin-projects'],
    queryFn: async () => {
      const res = await fetch('/api/projects');
      if (!res.ok) throw new Error('Failed to load projects');
      return res.json();
    },
  });

  async function refreshAll() {
    await queryClient.invalidateQueries({ queryKey: ['admin-projects'] });
    await queryClient.invalidateQueries({ queryKey: ['overview'] });
  }

  async function handleValidateTarget() {
    setValidating(true);
    setValidateError(null);
    setValidatedMeta(null);
    try {
      const res = await fetch('/api/targets/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform, identifier: identifier.trim() }),
      });
      const json = (await res.json()) as {
        valid?: boolean;
        countsTowardTotal?: boolean;
        metadata?: {
          displayName: string;
          latestVersion?: string;
          externalUrl?: string;
          iconUrl?: string;
        };
        error?: string;
      };
      if (!res.ok || !json.valid || !json.metadata) {
        setValidateError(json.error || '校验未通过');
      } else {
        setValidatedMeta({
          ...json.metadata,
          countsTowardTotal: json.countsTowardTotal ?? true,
        });
      }
    } finally {
      setValidating(false);
    }
  }

  async function handleAddTarget(e: React.FormEvent) {
    e.preventDefault();
    if (!addTargetProjectId || !identifier.trim()) return;
    const res = await fetch('/api/targets', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: addTargetProjectId,
        platform,
        identifier: identifier.trim(),
        displayName: validatedMeta?.displayName,
        countsTowardTotal: validatedMeta?.countsTowardTotal,
        latestVersion: validatedMeta?.latestVersion,
        externalUrl: validatedMeta?.externalUrl,
        iconUrl: validatedMeta?.iconUrl,
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setValidateError(json.error || '添加失败');
      return;
    }
    setAddTargetProjectId(null);
    setIdentifier('');
    setValidatedMeta(null);
    setBanner('目标已添加，可点击右侧「回溯」拉取历史数据。');
    await refreshAll();
  }

  async function handleCreateEmptyProject(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: newProjName.trim(),
        slug: newProjSlug.trim().toLowerCase(),
      }),
    });
    if (res.ok) {
      setShowNewProj(false);
      setNewProjName('');
      setNewProjSlug('');
      await refreshAll();
    }
  }

  async function handleSyncTarget(targetId: string, backfill: boolean) {
    setSyncingId(targetId);
    setBanner(null);
    try {
      const res = await fetch('/api/sync/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId, backfill }),
      });
      const json = (await res.json()) as {
        succeeded?: number;
        results?: Array<{ recordsUpserted: number; error?: string }>;
      };
      const first = json.results?.[0];
      if (first?.error) {
        setBanner(`同步失败: ${first.error}`);
      } else {
        setBanner(`同步成功，写入 ${first?.recordsUpserted ?? 0} 条记录。`);
      }
      await refreshAll();
    } finally {
      setSyncingId(null);
    }
  }

  async function handleToggleCountable(t: TargetItem) {
    await fetch(`/api/targets/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ countsTowardTotal: !t.countsTowardTotal }),
    });
    await refreshAll();
  }

  async function handleDeleteTarget(t: TargetItem) {
    await fetch(`/api/targets/${t.id}`, { method: 'DELETE' });
    await refreshAll();
  }

  async function handleDeleteProject(p: ProjectWithTargets) {
    await fetch(`/api/projects/${p.id}`, { method: 'DELETE' });
    await refreshAll();
  }

  async function handleTogglePin(p: ProjectWithTargets) {
    const nextOrder = p.sortOrder < 0 ? 0 : -10;
    await fetch(`/api/projects/${p.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sortOrder: nextOrder }),
    });
    await refreshAll();
  }

  async function handleSaveProjectEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProjId) return;
    await fetch(`/api/projects/${editingProjId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: editProjName.trim(),
        repoUrl: editProjRepo.trim(),
      }),
    });
    setEditingProjId(null);
    await refreshAll();
  }

  const projectsList = useMemo(() => projQuery.data?.projects ?? [], [projQuery.data]);

  const objectCounts = useMemo(() => {
    const map = new Map<ProjectObjectType, number>();
    for (const p of projectsList) {
      const ot = p.primaryObjectType ?? 'github_repo';
      map.set(ot, (map.get(ot) ?? 0) + 1);
    }
    return map;
  }, [projectsList]);

  const visibleProjects = useMemo(() => {
    const q = searchKeyword.trim().toLowerCase();
    const filtered = projectsList.filter((p) => {
      const ot = p.primaryObjectType ?? 'github_repo';
      if (objectFilter !== 'all' && ot !== objectFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.repoUrl ?? '').toLowerCase().includes(q) ||
        p.targets.some((t) => t.identifier.toLowerCase().includes(q))
      );
    });

    if (sortMode === 'default') return filtered;

    const list = [...filtered];
    list.sort((a, b) => {
      switch (sortMode) {
        case 'downloads':
          return b.totalCumulative - a.totalCumulative;
        case 'stars':
          return (b.stars ?? 0) - (a.stars ?? 0);
        case 'channels':
          return b.targets.length - a.targets.length;
        case 'object_type': {
          const idxA = OBJECT_TYPE_ORDER.indexOf(a.primaryObjectType ?? 'github_repo');
          const idxB = OBJECT_TYPE_ORDER.indexOf(b.primaryObjectType ?? 'github_repo');
          if (idxA !== idxB) return idxA - idxB;
          return b.totalCumulative - a.totalCumulative;
        }
        case 'name':
          return a.name.localeCompare(b.name, 'zh-CN');
        default:
          return 0;
      }
    });
    return list;
  }, [projectsList, objectFilter, searchKeyword, sortMode]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand-text" />
            <span>监控项目与渠道目标配置</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            支持将同一产品的 GitHub、npm、npmmirror、dsh-market、VS Code 与 Open VSX 归入一个项目统一统计。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewProj((v) => !v)}
            className="h-8 px-3 rounded-md text-xs border border-[var(--border)] inline-flex items-center gap-1.5 hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>新建空项目</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (ghStatus?.connected) {
                openScannerModal();
              } else {
                openConnectModal();
              }
            }}
            className="h-8 px-3 rounded-md text-xs font-medium border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <GitHubIcon className="h-3.5 w-3.5" />
            <span>{ghStatus?.connected ? '扫描我的项目' : '连接 GitHub 扫描'}</span>
            {(ghStatus?.scanDigest?.newlyDiscoveredCount ?? 0) > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-500">
                +{ghStatus?.scanDigest?.newlyDiscoveredCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setDiscoverTargetProjectId(undefined);
              setDiscoverOpen(true);
            }}
            className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>一键自动发现项目</span>
          </button>
        </div>
      </div>

      {banner && (
        <div className="rounded-md border border-brand-border bg-brand-soft px-3 py-2 text-xs font-mono text-brand-text">
          {banner}
        </div>
      )}

      {showNewProj && (
        <form
          onSubmit={handleCreateEmptyProject}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-end gap-3"
        >
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-muted)]">项目名称</label>
            <input
              type="text"
              required
              value={newProjName}
              onChange={(e) => setNewProjName(e.target.value)}
              placeholder="例如 My DSH Plugin"
              className="h-8 px-2.5 rounded text-xs bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] text-[var(--fg-muted)]">Slug (仅小写字母/数字/连字符)</label>
            <input
              type="text"
              required
              pattern="[a-z0-9-]+"
              value={newProjSlug}
              onChange={(e) => setNewProjSlug(e.target.value)}
              placeholder="my-dsh-plugin"
              className="h-8 px-2.5 rounded text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>
          <button
            type="submit"
            className="h-8 px-3 rounded text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer"
          >
            创建
          </button>
        </form>
      )}

      {/* Sort & Object Filter Bar */}
      {projectsList.length > 0 && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => setObjectFilter('all')}
              className={`px-2 py-1 rounded-md border cursor-pointer ${
                objectFilter === 'all'
                  ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
              }`}
            >
              全部对象 ({projectsList.length})
            </button>
            {OBJECT_TYPE_ORDER.map((ot) => {
              const cnt = objectCounts.get(ot) ?? 0;
              if (cnt === 0) return null;
              return (
                <button
                  key={ot}
                  type="button"
                  onClick={() => setObjectFilter(ot)}
                  className={`px-2 py-1 rounded-md border cursor-pointer ${
                    objectFilter === ot
                      ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                  }`}
                >
                  {OBJECT_TYPE_LABELS[ot]} ({cnt})
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
              <input
                type="text"
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                placeholder="筛选项目或包名..."
                className="h-8 pl-8 pr-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)] w-44"
              />
            </div>

            <select
              aria-label="项目排序方式"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as TargetsSortMode)}
              className="h-8 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
            >
              <option value="default">排序：默认置顶优先</option>
              <option value="downloads">排序：累计下载从高到低</option>
              <option value="stars">排序：GitHub Stars 从高到低</option>
              <option value="channels">排序：渠道数从多到少</option>
              <option value="object_type">排序：按对象类型分组</option>
              <option value="name">排序：名称 A-Z</option>
            </select>
          </div>
        </div>
      )}

      <div className="space-y-4">
        {visibleProjects.map((proj) => (
          <div
            key={proj.id}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--surface-muted)]/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-sm">{proj.name}</span>
                <span className="text-xs font-mono text-[var(--fg-muted)]">/{proj.slug}</span>
                {proj.primaryObjectType && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]">
                    {OBJECT_TYPE_LABELS[proj.primaryObjectType]}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono border border-[var(--border)] bg-[var(--bg)]">
                  聚合总量 {formatNumber(proj.totalCumulative)}
                </span>
                {(proj.stars ?? 0) > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono border border-amber-500/30 bg-amber-500/10 text-amber-500 inline-flex items-center gap-1">
                    <Star className="h-3 w-3" />
                    <span>{formatCompactNumber(proj.stars ?? 0)}</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => void handleTogglePin(proj)}
                  className={`px-2 py-1 rounded border inline-flex items-center gap-1 cursor-pointer ${
                    proj.sortOrder < 0
                      ? 'border-brand-border bg-brand-soft text-brand-text'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                  }`}
                  title="置顶后将优先显示在仪表盘下拉框顶部"
                >
                  <Pin className="h-3 w-3" />
                  <span>{proj.sortOrder < 0 ? '已置顶' : '置顶'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProjId(proj.id);
                    setEditProjName(proj.name);
                    setEditProjRepo(proj.repoUrl ?? '');
                  }}
                  className="p-1.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                  title="编辑项目名称与仓库地址"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDiscoverTargetProjectId(proj.id);
                    setDiscoverOpen(true);
                  }}
                  className="px-2.5 py-1 rounded border border-brand-border bg-brand-soft text-brand-text hover:opacity-90 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>按链接追加</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddTargetProjectId(proj.id);
                    setValidatedMeta(null);
                    setValidateError(null);
                  }}
                  className="px-2.5 py-1 rounded border border-[var(--border)] bg-[var(--bg)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>手动添加</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteProject(proj)}
                  className="p-1.5 rounded border border-[var(--border)] text-[var(--fg-muted)] hover:text-red-500 cursor-pointer"
                  title="删除整个项目"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {editingProjId === proj.id && (
              <form
                onSubmit={handleSaveProjectEdit}
                className="px-4 py-3 border-b border-[var(--border)] bg-[var(--bg)]/60 flex flex-wrap items-end gap-2.5"
              >
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--fg-muted)]">项目名称</label>
                  <input
                    type="text"
                    required
                    value={editProjName}
                    onChange={(e) => setEditProjName(e.target.value)}
                    className="h-8 px-2.5 rounded text-xs bg-[var(--surface)] border border-[var(--border)]"
                  />
                </div>
                <div className="space-y-1 flex-1 min-w-[220px]">
                  <label className="text-[11px] text-[var(--fg-muted)]">GitHub 仓库 URL</label>
                  <input
                    type="url"
                    value={editProjRepo}
                    onChange={(e) => setEditProjRepo(e.target.value)}
                    placeholder="https://github.com/owner/repo"
                    className="w-full h-8 px-2.5 rounded text-xs font-mono bg-[var(--surface)] border border-[var(--border)]"
                  />
                </div>
                <button
                  type="submit"
                  className="h-8 px-3 rounded text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer"
                >
                  保存
                </button>
                <button
                  type="button"
                  onClick={() => setEditingProjId(null)}
                  className="h-8 px-2.5 rounded text-xs text-[var(--fg-muted)] cursor-pointer"
                >
                  取消
                </button>
              </form>
            )}

            {addTargetProjectId === proj.id && (
              <form
                onSubmit={handleAddTarget}
                className="p-4 border-b border-[var(--border)] bg-[var(--bg)]/60 space-y-3"
              >
                <div className="flex flex-wrap items-end gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--fg-muted)]">平台</label>
                    <select
                      value={platform}
                      onChange={(e) => {
                        setPlatform(e.target.value);
                        setValidatedMeta(null);
                      }}
                      className="h-8 px-2.5 rounded text-xs bg-[var(--surface)] border border-[var(--border)]"
                    >
                      <option value="npm">npm</option>
                      <option value="npmmirror">npmmirror</option>
                      <option value="github_release">github_release</option>
                      <option value="dsh_market">dsh_market</option>
                      <option value="vscode">vscode</option>
                      <option value="openvsx">openvsx</option>
                    </select>
                  </div>
                  <div className="space-y-1 flex-1 min-w-[220px]">
                    <label className="text-[11px] text-[var(--fg-muted)]">
                      目标标识 (包名 / owner/repo / publisher.ext)
                    </label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => {
                        setIdentifier(e.target.value);
                        setValidatedMeta(null);
                      }}
                      placeholder="例如 dshmarket 或 owner/repo"
                      className="w-full h-8 px-2.5 rounded text-xs font-mono bg-[var(--surface)] border border-[var(--border)]"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleValidateTarget()}
                    disabled={validating || !identifier.trim()}
                    className="h-8 px-3 rounded text-xs border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    {validating ? '校验中...' : '实时校验'}
                  </button>
                  <button
                    type="submit"
                    className="h-8 px-3 rounded text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer"
                  >
                    保存目标
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddTargetProjectId(null)}
                    className="h-8 px-2.5 rounded text-xs text-[var(--fg-muted)] cursor-pointer"
                  >
                    取消
                  </button>
                </div>

                {validatedMeta && (
                  <div className="text-xs text-emerald-500 flex items-center gap-2 font-mono">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>
                      校验通过：{validatedMeta.displayName} (最新 v{validatedMeta.latestVersion ?? '—'})
                    </span>
                  </div>
                )}
                {validateError && <p className="text-xs text-red-500">{validateError}</p>}
              </form>
            )}

            <div className="divide-y divide-[var(--border)]">
              {proj.targets.length === 0 ? (
                <div className="px-4 py-6 text-xs text-[var(--fg-muted)] text-center">
                  该项目暂无监控目标，点击「添加渠道」挂载数据源。
                </div>
              ) : (
                proj.targets.map((t) => (
                  <div
                    key={t.id}
                    className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded font-mono text-[11px] border border-[var(--border)] bg-[var(--bg)]">
                        {t.platform}
                      </span>
                      <span className="font-mono font-medium truncate">{t.identifier}</span>
                      {t.latestVersion && (
                        <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                          v{t.latestVersion}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleToggleCountable(t)}
                        className={`px-1.5 py-0.5 rounded text-[10px] border cursor-pointer ${
                          t.countsTowardTotal
                            ? 'border-brand-border bg-brand-soft text-brand-text'
                            : 'border-[var(--border)] text-[var(--fg-muted)]'
                        }`}
                        title="点击切换是否计入项目总下载量"
                      >
                        {t.countsTowardTotal ? '计入总量' : '仅元数据(防重)'}
                      </button>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                        {formatNumber(t.latestCumulative)} · {formatRelativeTime(t.lastSyncedAt ? new Date(t.lastSyncedAt) : null)}
                      </span>
                      <button
                        type="button"
                        disabled={syncingId === t.id}
                        onClick={() => void handleSyncTarget(t.id, false)}
                        className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1 cursor-pointer"
                        title="同步最近数据"
                      >
                        {syncingId === t.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                        <span>同步</span>
                      </button>
                      <button
                        type="button"
                        disabled={syncingId === t.id}
                        onClick={() => void handleSyncTarget(t.id, true)}
                        className="px-2 py-1 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1 cursor-pointer"
                        title="执行完整历史回溯"
                      >
                        <History className="h-3 w-3" />
                        <span>回溯</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteTarget(t)}
                        className="p-1 text-[var(--fg-muted)] hover:text-red-500 cursor-pointer"
                        title="移除目标"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>

      <SmartDiscoveryModal
        open={discoverOpen}
        onClose={() => {
          setDiscoverOpen(false);
          setDiscoverTargetProjectId(undefined);
        }}
        targetExistingProjectId={discoverTargetProjectId}
        existingProjects={projectsList.map((p) => ({
          id: p.id,
          slug: p.slug,
          name: p.name,
        }))}
        onCreated={refreshAll}
      />
    </div>
  );
}
