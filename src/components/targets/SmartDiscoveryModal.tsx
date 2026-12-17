'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ExternalLink,
  FolderPlus,
  GitMerge,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { DiscoveryResult } from '@/collectors/discover';
import { parseMultiSourceInput } from '@/collectors/url-parser';
import { PLATFORM_COLORS, type PlatformType } from '@/collectors/types';
import {
  ProjectSmartSelect,
  type ProjectSelectOption,
} from '@/components/shared/ProjectSmartSelect';

export type ExistingProjectRef = ProjectSelectOption;

interface SmartDiscoveryModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => Promise<void>;
  initialQuery?: string;
  targetExistingProjectId?: string;
  existingProjects?: ExistingProjectRef[];
}

interface CompletedSyncSummary {
  projectSlug: string;
  projectName: string;
  results: Array<{
    platform: string;
    identifier: string;
    status: string;
    recordsUpserted: number;
    error?: string;
  }>;
}

export function SmartDiscoveryModal({
  open,
  onClose,
  onCreated,
  initialQuery = '',
  targetExistingProjectId,
  existingProjects = [],
}: SmartDiscoveryModalProps) {
  if (!open) return null;

  return (
    <SmartDiscoveryDialogInner
      key={`${initialQuery}::${targetExistingProjectId ?? ''}`}
      onClose={onClose}
      onCreated={onCreated}
      initialQuery={initialQuery}
      targetExistingProjectId={targetExistingProjectId}
      existingProjects={existingProjects}
    />
  );
}

function SmartDiscoveryDialogInner({
  onClose,
  onCreated,
  initialQuery,
  targetExistingProjectId,
  existingProjects,
}: Omit<SmartDiscoveryModalProps, 'open'> & {
  initialQuery: string;
  existingProjects: ExistingProjectRef[];
}) {
  const shouldAutoRun = Boolean(initialQuery.trim());
  const [query, setQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(shouldAutoRun);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [projectName, setProjectName] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [attachMode, setAttachMode] = useState<'new' | 'append'>(
    targetExistingProjectId ? 'append' : 'new'
  );
  const [appendProjectId, setAppendProjectId] = useState(targetExistingProjectId ?? '');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [runBackfill, setRunBackfill] = useState(true);
  const [completedSummary, setCompletedSummary] = useState<CompletedSyncSummary | null>(null);
  const autoRanRef = useRef(false);

  const parsedPreview = useMemo(() => parseMultiSourceInput(query), [query]);

  const executeDiscovery = useCallback(
    async (rawText: string) => {
      const q = rawText.trim();
      if (!q) return;
      setSearching(true);
      setError(null);
      setResult(null);
      setCompletedSummary(null);

      try {
        const res = await fetch('/api/discover', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q }),
        });
        const json = (await res.json()) as DiscoveryResult & { error?: string };
        if (!res.ok) {
          setError(json.error || '探测失败');
          return;
        }
        setResult(json);
        setProjectName(json.suggestedProject.name);
        setProjectSlug(json.suggestedProject.slug);

        if (targetExistingProjectId) {
          setAttachMode('append');
          setAppendProjectId(targetExistingProjectId);
        } else if (json.existingProject) {
          setAttachMode('append');
          setAppendProjectId(json.existingProject.id);
        } else {
          setAttachMode('new');
        }

        const selectable = json.suggestedTargets.filter((t) => !t.alreadyMonitored);
        setSelectedKeys(
          new Set(selectable.map((t) => `${t.platform}:${t.identifier}`))
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : '请求失败');
      } finally {
        setSearching(false);
      }
    },
    [targetExistingProjectId]
  );

  useEffect(() => {
    if (shouldAutoRun && !autoRanRef.current) {
      autoRanRef.current = true;
      void executeDiscovery(initialQuery);
    }
  }, [shouldAutoRun, initialQuery, executeDiscovery]);

  function handleDiscoverSubmit(e: React.FormEvent) {
    e.preventDefault();
    void executeDiscovery(query);
  }

  function toggleKey(k: string) {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  }

  async function handleConfirmCreate() {
    if (!result) return;
    setCreating(true);
    setError(null);

    try {
      const chosen = result.suggestedTargets.filter((t) =>
        selectedKeys.has(`${t.platform}:${t.identifier}`)
      );

      let targetProjId = '';
      let targetProjSlug = projectSlug.trim();
      let targetProjName = projectName.trim();

      if (attachMode === 'append' && appendProjectId) {
        const res = await fetch('/api/targets/batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: appendProjectId,
            targets: chosen,
          }),
        });
        const json = (await res.json()) as {
          project?: { id: string; slug: string; name: string };
          error?: string;
        };
        if (!res.ok || !json.project) {
          setError(json.error || '追加渠道失败');
          return;
        }
        targetProjId = json.project.id;
        targetProjSlug = json.project.slug;
        targetProjName = json.project.name;
      } else {
        const res = await fetch('/api/projects', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: targetProjName,
            slug: targetProjSlug,
            description: result.suggestedProject.description,
            repoUrl: result.suggestedProject.repoUrl || '',
            homepageUrl: result.suggestedProject.homepageUrl || '',
            iconUrl: result.suggestedProject.iconUrl || '',
            targets: chosen,
          }),
        });
        const json = (await res.json()) as {
          project?: { id: string; slug: string; name: string };
          error?: string;
        };
        if (!res.ok || !json.project) {
          setError(json.error || '创建项目失败');
          return;
        }
        targetProjId = json.project.id;
        targetProjSlug = json.project.slug;
        targetProjName = json.project.name;
      }

      let syncResults: CompletedSyncSummary['results'] = [];
      if (runBackfill && targetProjId) {
        const syncRes = await fetch('/api/sync/trigger', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: targetProjId,
            backfill: true,
          }),
        });
        const syncJson = (await syncRes.json()) as {
          results?: CompletedSyncSummary['results'];
        };
        syncResults = syncJson.results ?? [];
      }

      await onCreated();

      if (syncResults.length > 0) {
        setCompletedSummary({
          projectSlug: targetProjSlug,
          projectName: targetProjName,
          results: syncResults,
        });
      } else {
        onClose();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="智能发现多渠道监控资产"
    >
      <div className="w-full max-w-2xl rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-brand-text" />
            <span>智能识别与批量地址接入</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
            aria-label="关闭弹窗"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {completedSummary ? (
          <div className="space-y-4 py-2">
            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 flex items-center gap-2.5 text-xs text-emerald-500">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                项目 <strong>{completedSummary.projectName}</strong> 已成功接入并完成首轮历史回溯！
              </span>
            </div>

            <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)]">
              {completedSummary.results.map((r) => (
                <div
                  key={`${r.platform}:${r.identifier}`}
                  className="px-3 py-2 flex items-center justify-between text-xs"
                >
                  <span className="font-mono">
                    {r.platform} · {r.identifier}
                  </span>
                  {r.status === 'success' ? (
                    <span className="text-emerald-500 font-mono">
                      已写入 {r.recordsUpserted} 条
                    </span>
                  ) : (
                    <span className="text-red-500 font-mono truncate max-w-[220px]">
                      {r.error || '失败'}
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-md text-xs border border-[var(--border)] cursor-pointer"
              >
                留在本页
              </button>
              <Link
                href={`/projects/${encodeURIComponent(completedSummary.projectSlug)}`}
                onClick={onClose}
                className="px-4 py-1.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5"
              >
                <span>查看项目监控面板</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <>
            <form onSubmit={handleDiscoverSubmit} className="space-y-2.5">
              <textarea
                rows={3}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  '支持粘贴任意链接或 CLI 命令（可多行同时粘贴）：\nhttps://github.com/owner/repo\nhttps://www.npmjs.com/package/@scope/pkg\nhttps://awesome-dsh-plugin.com/p/owner/repo/  或  dsh plugin add pkg'
                }
                className="w-full p-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)] focus:outline-none focus:ring-1 focus:ring-brand-ring resize-y"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[var(--fg-muted)]">示例：</span>
                  <button
                    type="button"
                    onClick={() => setQuery('https://github.com/dsh-market/dsh-market')}
                    className="px-2 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] font-mono cursor-pointer"
                  >
                    dsh-market
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuery('https://www.npmjs.com/package/@anonyjcy/dsh-j-space')}
                    className="px-2 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] font-mono cursor-pointer"
                  >
                    @anonyjcy/dsh-j-space
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={searching || !query.trim()}
                  className="h-8 px-4 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {searching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>{searching ? '正在交叉探测...' : '解析并探测渠道'}</span>
                </button>
              </div>

              {parsedPreview.chips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] pt-1">
                  <span className="text-[var(--fg-muted)]">实时识别：</span>
                  {parsedPreview.chips.map((c) => {
                    const color = PLATFORM_COLORS[c.platform as PlatformType] ?? '#10B981';
                    return (
                      <span
                        key={`${c.platform}:${c.identifier}`}
                        className="px-2 py-0.5 rounded-full font-mono border"
                        style={{
                          borderColor: `${color}44`,
                          backgroundColor: `${color}14`,
                          color,
                        }}
                      >
                        {c.label}
                      </span>
                    );
                  })}
                </div>
              )}
            </form>

            {error && (
              <div className="p-2.5 rounded border border-red-500/30 bg-red-500/10 text-xs text-red-500">
                {error}
              </div>
            )}

            {result && (
              <div className="space-y-4 pt-3 border-t border-[var(--border)]">
                {(result.existingProject || existingProjects.length > 0) && (
                  <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={attachMode === 'new'}
                          onChange={() => setAttachMode('new')}
                        />
                        <FolderPlus className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                        <span>新建独立项目</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={attachMode === 'append'}
                          onChange={() => {
                            setAttachMode('append');
                            if (!appendProjectId) {
                              setAppendProjectId(
                                result.existingProject?.id ?? existingProjects[0]?.id ?? ''
                              );
                            }
                          }}
                        />
                        <GitMerge className="h-3.5 w-3.5 text-brand-text" />
                        <span>
                          追加到已有项目
                          {result.existingProject ? ` (${result.existingProject.name})` : ''}
                        </span>
                      </label>
                    </div>

                    {attachMode === 'append' && (
                      <ProjectSmartSelect
                        projects={(() => {
                          if (
                            result.existingProject &&
                            !existingProjects.some(
                              (p) => p.id === result.existingProject!.id
                            )
                          ) {
                            return [
                              {
                                id: result.existingProject.id,
                                slug: result.existingProject.slug,
                                name: result.existingProject.name,
                              },
                              ...existingProjects,
                            ];
                          }
                          return existingProjects;
                        })()}
                        value={appendProjectId}
                        onChange={setAppendProjectId}
                        includeAllOption={false}
                        ariaLabel="选择要追加渠道的已有项目"
                      />
                    )}
                  </div>
                )}

                {attachMode === 'new' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--fg-muted)]">项目显示名称</label>
                      <input
                        type="text"
                        value={projectName}
                        onChange={(e) => setProjectName(e.target.value)}
                        className="w-full h-8 px-2.5 rounded text-xs bg-[var(--bg)] border border-[var(--border)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--fg-muted)]">
                        URL Slug (唯一标识)
                      </label>
                      <input
                        type="text"
                        value={projectSlug}
                        onChange={(e) => setProjectSlug(e.target.value)}
                        className="w-full h-8 px-2.5 rounded text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
                      />
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-medium flex items-center justify-between">
                    <span>发现以下关联渠道 ({result.suggestedTargets.length})</span>
                    {result.dshCatalogMatch && (
                      <span className="text-[11px] font-mono text-emerald-500">
                        已收录于 dsh-market (#{result.dshCatalogMatch.marketRank ?? '—'})
                      </span>
                    )}
                  </div>

                  {result.suggestedTargets.length === 0 ? (
                    <p className="text-xs text-[var(--fg-muted)] py-3">
                      未自动匹配到公开渠道，请检查链接拼写或改用「添加渠道」手动录入。
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {result.suggestedTargets.map((t) => {
                        const key = `${t.platform}:${t.identifier}`;
                        const checked = selectedKeys.has(key);
                        const disabled = Boolean(t.alreadyMonitored && attachMode === 'append');
                        return (
                          <label
                            key={key}
                            className={`flex items-start gap-2.5 p-2.5 rounded-md border transition-colors ${
                              disabled
                                ? 'opacity-60 border-[var(--border)] bg-[var(--bg)] cursor-not-allowed'
                                : checked
                                  ? 'border-brand-border bg-brand-soft cursor-pointer'
                                  : 'border-[var(--border)] bg-[var(--bg)] cursor-pointer'
                            }`}
                          >
                            <input
                              type="checkbox"
                              disabled={disabled}
                              checked={disabled ? false : checked}
                              onChange={() => toggleKey(key)}
                              className="mt-0.5"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                                <span>{t.displayName}</span>
                                {t.latestVersion && (
                                  <span className="font-mono text-[10px] text-[var(--fg-muted)]">
                                    v{t.latestVersion}
                                  </span>
                                )}
                                {!t.countsTowardTotal && (
                                  <span className="px-1.5 py-0.2 rounded border border-[var(--border)] text-[10px] text-[var(--fg-muted)]">
                                    仅元数据(防重)
                                  </span>
                                )}
                                {t.alreadyMonitored && (
                                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-500 text-[10px] font-mono">
                                    已在监控中
                                  </span>
                                )}
                              </div>
                              {t.previewNote && (
                                <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                                  {t.previewNote}
                                </p>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs text-[var(--fg-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={runBackfill}
                    onChange={(e) => setRunBackfill(e.target.checked)}
                  />
                  <span>确认后立即执行历史回溯同步（自动拉取 npm / npmmirror 历史趋势与基线）</span>
                </label>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-1.5 rounded-md text-xs border border-[var(--border)] cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={
                      creating ||
                      selectedKeys.size === 0 ||
                      (attachMode === 'new' && (!projectName.trim() || !projectSlug.trim())) ||
                      (attachMode === 'append' && !appendProjectId)
                    }
                    onClick={() => void handleConfirmCreate()}
                    className="px-4 py-1.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {creating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {creating
                        ? '正在接入并回溯...'
                        : attachMode === 'append'
                          ? '追加选定渠道'
                          : '确认接入项目'}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
