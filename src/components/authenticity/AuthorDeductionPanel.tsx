'use client';

import React, { useState } from 'react';
import { Plus, Save, Scissors, Trash2 } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import type { AuthenticityPayload } from '@/lib/authenticity';

export function AuthorDeductionPanel({
  data,
  onSaved,
}: {
  data: AuthenticityPayload;
  onSaved: () => Promise<void>;
}) {
  const { authenticated, desktopMode, setLoginModalOpen } = useAdminAuth();
  const scopeKey = data.selectedProjectId || '__all__';

  const [mirrorDraft, setMirrorDraft] = useState<string | null>(null);
  const [githubDraft, setGithubDraft] = useState<string | null>(null);
  const [npmDraft, setNpmDraft] = useState<string | null>(null);

  const [logDate, setLogDate] = useState(() => data.range.to);
  const [logPlatform, setLogPlatform] = useState<'npmmirror' | 'github_release' | 'npm' | 'all'>(
    'npmmirror'
  );
  const [logCount, setLogCount] = useState('3');
  const [logNote, setLogNote] = useState('');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const mirrorVal = mirrorDraft ?? String(data.activeConfig.perReleaseMirror);
  const githubVal = githubDraft ?? String(data.activeConfig.perReleaseGithub);
  const npmVal = npmDraft ?? String(data.activeConfig.perReleaseNpm);

  async function submitPatch(payload: Record<string, unknown>, okMessage: string) {
    if (!authenticated && !desktopMode) {
      setLoginModalOpen(true);
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/authenticity/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback(json.error || '保存失败');
        return;
      }
      setMirrorDraft(null);
      setGithubDraft(null);
      setNpmDraft(null);
      setFeedback(okMessage);
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveReleaseDefaults(e: React.FormEvent) {
    e.preventDefault();
    await submitPatch(
      {
        scopeKey,
        perReleaseMirror: Math.max(0, Math.round(Number(mirrorVal) || 0)),
        perReleaseGithub: Math.max(0, Math.round(Number(githubVal) || 0)),
        perReleaseNpm: Math.max(0, Math.round(Number(npmVal) || 0)),
      },
      '已保存发版默认自测扣减参数'
    );
  }

  async function handleAddManualLog(e: React.FormEvent) {
    e.preventDefault();
    const count = Math.max(1, Math.round(Number(logCount) || 0));
    if (!logDate || count <= 0) return;
    await submitPatch(
      {
        scopeKey,
        addManualLog: {
          projectId: data.selectedProjectId,
          date: logDate,
          platform: logPlatform,
          count,
          note: logNote.trim(),
        },
      },
      '已新增单日自测扣减记录并重算净量'
    );
    setLogNote('');
  }

  async function handleDeleteLog(id: string) {
    await submitPatch(
      {
        scopeKey,
        deleteManualLogId: id,
      },
      '已移除自测扣减记录'
    );
  }

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Scissors className="h-4 w-4 text-violet-400" />
            <span>作者维护与自测下载扣减器</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            把你自己发版验证、重装调试或 CI 拉取的次数精准剔除，确保剩余净量更接近真实外部用户。
          </p>
        </div>
        {feedback && (
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-brand-soft text-brand-text border border-brand-border">
            {feedback}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Per-release auto deduction */}
        <form
          onSubmit={handleSaveReleaseDefaults}
          className="lg:col-span-5 rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-3"
        >
          <div className="text-xs font-semibold">1. 每次发版默认自测扣减（发版日自动触发）</div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-muted)] block">npmmirror (次/版)</span>
              <input
                type="number"
                min={0}
                max={500}
                value={mirrorVal}
                onChange={(e) => setMirrorDraft(e.target.value)}
                className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] font-mono text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-muted)] block">GitHub Rel (次/版)</span>
              <input
                type="number"
                min={0}
                max={500}
                value={githubVal}
                onChange={(e) => setGithubDraft(e.target.value)}
                className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] font-mono text-xs"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[var(--fg-muted)] block">npm 官方 (次/版)</span>
              <input
                type="number"
                min={0}
                max={500}
                value={npmVal}
                onChange={(e) => setNpmDraft(e.target.value)}
                className="w-full h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] font-mono text-xs"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-[var(--fg-muted)]">
              同日多平台发版自动去重计为 1 次发版
            </span>
            <button
              type="submit"
              disabled={saving}
              className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>保存默认扣减</span>
            </button>
          </div>
        </form>

        {/* Manual date log */}
        <div className="lg:col-span-7 rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-3">
          <div className="text-xs font-semibold">2. 单日自测 / 运维调试记录登记</div>
          <form onSubmit={handleAddManualLog} className="grid grid-cols-2 sm:grid-cols-12 gap-2">
            <input
              type="date"
              value={logDate}
              onChange={(e) => setLogDate(e.target.value)}
              aria-label="自测日期"
              className="sm:col-span-3 h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] font-mono text-xs"
            />
            <select
              value={logPlatform}
              onChange={(e) =>
                setLogPlatform(
                  e.target.value as 'npmmirror' | 'github_release' | 'npm' | 'all'
                )
              }
              aria-label="自测渠道"
              className="sm:col-span-3 h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
            >
              <option value="npmmirror">npmmirror</option>
              <option value="github_release">GitHub Releases</option>
              <option value="npm">npm 官方</option>
              <option value="all">自动顺次扣减</option>
            </select>
            <input
              type="number"
              min={1}
              max={10000}
              value={logCount}
              onChange={(e) => setLogCount(e.target.value)}
              placeholder="次数"
              aria-label="自测次数"
              className="sm:col-span-2 h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] font-mono text-xs"
            />
            <input
              type="text"
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder="备注（如：本地重装测试）"
              aria-label="自测备注"
              className="sm:col-span-3 h-8 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
            />
            <button
              type="submit"
              disabled={saving}
              className="sm:col-span-1 h-8 px-2 rounded bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center justify-center cursor-pointer"
              aria-label="添加扣减记录"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>

          {data.scopedManualLogs.length === 0 ? (
            <div className="text-[11px] text-[var(--fg-muted)] py-2">
              暂无手动自测扣减记录；若某天你手动测试下载较多，可随时在此记一笔。
            </div>
          ) : (
            <div className="space-y-1 max-h-[120px] overflow-y-auto pr-1">
              {data.scopedManualLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[var(--border)] bg-[var(--surface)] text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0 font-mono text-[11px]">
                    <span>{log.date}</span>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg)] border border-[var(--border)]">
                      {log.platform}
                    </span>
                    <span className="text-violet-400 font-semibold">−{log.count}</span>
                    {log.note && (
                      <span className="font-sans text-[var(--fg-muted)] truncate">
                        {log.note}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDeleteLog(log.id)}
                    aria-label="删除扣减记录"
                    className="text-[var(--fg-muted)] hover:text-rose-500 p-1 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
