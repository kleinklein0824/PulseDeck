'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, FileText, Send } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';

interface AlertRuleBrief {
  id: string;
  name: string;
  channel: string;
}

export function DigestPanel({ selectedProjectId }: { selectedProjectId: string }) {
  const { authenticated, setLoginModalOpen } = useAdminAuth();
  const [period, setPeriod] = useState<'7d' | '30d'>('7d');
  const [copied, setCopied] = useState(false);
  const [selectedRuleId, setSelectedRuleId] = useState('');
  const [pushing, setPushing] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);

  const digestQuery = useQuery<{ title: string; markdown: string }>({
    queryKey: ['digest', selectedProjectId, period],
    queryFn: async () => {
      const sp = new URLSearchParams({ period });
      if (selectedProjectId) sp.set('projectId', selectedProjectId);
      const res = await fetch(`/api/digest?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to generate digest');
      return res.json();
    },
  });

  const alertsQuery = useQuery<{ rules: AlertRuleBrief[] }>({
    queryKey: ['digest-alert-rules'],
    enabled: authenticated,
    queryFn: async () => {
      const res = await fetch('/api/alerts');
      if (!res.ok) return { rules: [] };
      return res.json();
    },
  });

  async function handleCopy() {
    if (!digestQuery.data?.markdown) return;
    await navigator.clipboard.writeText(digestQuery.data.markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleDownloadMd() {
    if (!digestQuery.data?.markdown) return;
    const blob = new Blob([digestQuery.data.markdown], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pulsedeck-digest-${period}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handlePushWebhook() {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    if (!selectedRuleId) return;
    setPushing(true);
    setPushMsg(null);
    try {
      const res = await fetch('/api/digest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: selectedProjectId || undefined,
          period,
          ruleId: selectedRuleId,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      setPushMsg(json.ok ? '复盘简报已推送至目标群聊！' : `推送失败：${json.error ?? '未知错误'}`);
    } finally {
      setPushing(false);
    }
  }

  const rules = alertsQuery.data?.rules ?? [];

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <FileText className="h-4 w-4 text-brand-text" />
            <span>一键生成周报 / 月报 Markdown 复盘简报</span>
          </h3>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            自动汇总核心指标、国内外镜像占比、发版归因与里程碑 ETA，支持复制到 GitHub Discussion 或一键推送飞书/钉钉群。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
            <button
              type="button"
              onClick={() => setPeriod('7d')}
              className={`px-2.5 py-1 rounded cursor-pointer ${
                period === '7d' ? 'bg-[var(--surface-muted)] font-medium' : 'text-[var(--fg-muted)]'
              }`}
            >
              本周 (7d)
            </button>
            <button
              type="button"
              onClick={() => setPeriod('30d')}
              className={`px-2.5 py-1 rounded cursor-pointer ${
                period === '30d' ? 'bg-[var(--surface-muted)] font-medium' : 'text-[var(--fg-muted)]'
              }`}
            >
              本月 (30d)
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="h-8 px-3 rounded-md bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? '已复制' : '复制 Markdown'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMd}
            className="h-8 px-3 rounded-md border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出 .md</span>
          </button>
        </div>
      </div>

      <pre className="p-3.5 rounded-md border border-[var(--border)] bg-[var(--bg)] text-xs font-mono whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
        {digestQuery.isLoading ? '正在生成复盘简报...' : digestQuery.data?.markdown ?? ''}
      </pre>

      {rules.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs pt-1">
          <select
            value={selectedRuleId}
            onChange={(e) => setSelectedRuleId(e.target.value)}
            className="h-8 px-2.5 rounded border border-[var(--border)] bg-[var(--bg)]"
          >
            <option value="">选择已有告警通道推送简报...</option>
            {rules.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.channel})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!selectedRuleId || pushing}
            onClick={() => void handlePushWebhook()}
            className="h-8 px-3 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{pushing ? '推送中...' : '立即推送简报'}</span>
          </button>
          {pushMsg && <span className="font-mono text-emerald-500">{pushMsg}</span>}
        </div>
      )}
    </section>
  );
}
