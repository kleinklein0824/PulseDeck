'use client';

import React, { useState } from 'react';
import { BookmarkPlus, ExternalLink, Plus, Trash2 } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import { formatNumber, formatPct } from '@/lib/format';
import type { AnnotationImpact } from '@/lib/insights';

const CATEGORY_LABELS: Record<string, string> = {
  launch: '发版推广',
  article: '技术文章',
  social: '社媒传播',
  featured: '市场推荐',
  incident: '异常事件',
};

export function GrowthAnnotationsPanel({
  selectedProjectId,
  annotations,
  onChanged,
}: {
  selectedProjectId: string;
  annotations: AnnotationImpact[];
  onChanged: () => Promise<void>;
}) {
  const { authenticated, setLoginModalOpen } = useAdminAuth();
  const [eventDate, setEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [category, setCategory] = useState('launch');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch('/api/annotations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProjectId || null,
          eventDate,
          category,
          title: title.trim(),
          url: url.trim() || '',
        }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setError(json.error || '添加失败');
        return;
      }
      setTitle('');
      setUrl('');
      await onChanged();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id: string) {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    await fetch(`/api/annotations/${id}`, { method: 'DELETE' });
    await onChanged();
  }

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <BookmarkPlus className="h-4 w-4 text-amber-500" />
          <span>自定义运营事件标注与 ROI 归因</span>
        </h3>
        <p className="text-xs text-[var(--fg-muted)] mt-0.5">
          记录发帖推广、阮一峰周刊/技术博客收录或市场推荐事件，自动测算事件前后 7 日均值提升与净增量，并同步打点至趋势主图。
        </p>
      </div>

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
        <input
          type="date"
          required
          value={eventDate}
          onChange={(e) => setEventDate(e.target.value)}
          className="sm:col-span-2 h-8 px-2 rounded bg-[var(--bg)] border border-[var(--border)] font-mono"
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="sm:col-span-2 h-8 px-2 rounded bg-[var(--bg)] border border-[var(--border)]"
        >
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <input
          type="text"
          required
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="事件标题（如：发布 V2EX / 掘金推广贴）"
          className="sm:col-span-4 h-8 px-2.5 rounded bg-[var(--bg)] border border-[var(--border)]"
        />
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="链接 https://... (可选)"
          className="sm:col-span-2 h-8 px-2.5 rounded bg-[var(--bg)] border border-[var(--border)] font-mono"
        />
        <button
          type="submit"
          disabled={submitting || !title.trim()}
          className="sm:col-span-2 h-8 px-3 rounded font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>添加标注</span>
        </button>
      </form>

      {error && <p className="text-xs text-red-500">{error}</p>}

      <div className="divide-y divide-[var(--border)]">
        {annotations.length === 0 ? (
          <p className="py-6 text-center text-xs text-[var(--fg-muted)]">
            暂无自定义运营标注，可在上方添加任意发版推广或社媒传播日期。
          </p>
        ) : (
          annotations.map((ann) => (
            <div
              key={ann.id}
              className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-mono text-[11px] text-[var(--fg-muted)]">
                  {ann.eventDate}
                </span>
                <span className="px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-500 text-[10px]">
                  {CATEGORY_LABELS[ann.category] ?? ann.category}
                </span>
                <span className="font-medium truncate">{ann.title}</span>
                {ann.url && (
                  <a
                    href={ann.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="flex items-center gap-3 font-mono text-[11px] shrink-0">
                <span className="text-[var(--fg-muted)]">
                  {formatNumber(ann.before7dAvg)} → {formatNumber(ann.after7dAvg)}/日
                </span>
                <span
                  className={
                    ann.liftPct === null
                      ? 'text-[var(--fg-muted)]'
                      : ann.liftPct >= 0
                        ? 'text-emerald-500 font-medium'
                        : 'text-red-500'
                  }
                >
                  {formatPct(ann.liftPct)} (净增 {ann.netIncremental7d >= 0 ? '+' : ''}
                  {formatNumber(ann.netIncremental7d)})
                </span>
                <button
                  type="button"
                  onClick={() => void handleDelete(ann.id)}
                  className="p-1 text-[var(--fg-muted)] hover:text-red-500 cursor-pointer"
                  aria-label={`删除标注 ${ann.title}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
