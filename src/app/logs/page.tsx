'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, ScrollText } from 'lucide-react';
import { AdminAuthGate } from '@/components/targets/AdminAuthGate';

interface SyncLogItem {
  id: string;
  runId: string;
  triggerType: string;
  targetId: string | null;
  targetDisplayName: string;
  targetIdentifier: string | null;
  platform: string | null;
  status: string;
  httpStatus: number | null;
  recordsUpserted: number;
  durationMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  startedAtMs: number;
}

export default function LogsPage() {
  return (
    <AdminAuthGate
      title="采集任务审计日志"
      description="解锁管理员口令后可查看每次定时同步详情、报错堆栈并一键重试失败目标。"
    >
      <LogsViewer />
    </AdminAuthGate>
  );
}

function LogsViewer() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [retryingId, setRetryingId] = useState<string | null>(null);

  const logsQuery = useQuery<{ logs: SyncLogItem[] }>({
    queryKey: ['sync-logs', statusFilter],
    queryFn: async () => {
      const sp = new URLSearchParams({ limit: '80' });
      if (statusFilter) sp.set('status', statusFilter);
      const res = await fetch(`/api/sync/logs?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load logs');
      return res.json();
    },
  });

  async function handleRetry(targetId: string) {
    setRetryingId(targetId);
    try {
      await fetch('/api/sync/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetId }),
      });
      await queryClient.invalidateQueries({ queryKey: ['sync-logs'] });
    } finally {
      setRetryingId(null);
    }
  }

  const logs = logsQuery.data?.logs ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-brand-text" />
            <span>采集任务审计日志</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            追踪每次定时调度与手动同步的耗时、入库行数与 HTTP 状态码。
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
        >
          <option value="">全部状态</option>
          <option value="success">仅成功 (success)</option>
          <option value="failed">仅失败 (failed)</option>
        </select>
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] text-[var(--fg-muted)]">
              <th className="py-2.5 px-3">时间 (UTC/Local)</th>
              <th className="py-2.5 px-3">触发方式</th>
              <th className="py-2.5 px-3">目标</th>
              <th className="py-2.5 px-3">状态</th>
              <th className="py-2.5 px-3">入库行数</th>
              <th className="py-2.5 px-3">耗时</th>
              <th className="py-2.5 px-3">详情 / 操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[var(--fg-muted)]">
                  暂无采集日志记录
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id} className="hover:bg-[var(--surface-muted)]/40">
                  <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                    {new Date(l.startedAtMs).toLocaleString('zh-CN')}
                  </td>
                  <td className="py-2.5 px-3 font-mono">{l.triggerType}</td>
                  <td className="py-2.5 px-3 font-medium">
                    {l.targetDisplayName}
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[10px] border ${
                        l.status === 'success'
                          ? 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10'
                          : 'text-red-500 border-red-500/30 bg-red-500/10'
                      }`}
                    >
                      {l.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 font-mono">{l.recordsUpserted}</td>
                  <td className="py-2.5 px-3 font-mono">{l.durationMs} ms</td>
                  <td className="py-2.5 px-3 max-w-xs">
                    {l.errorMessage ? (
                      <div className="flex items-center gap-2">
                        <span className="text-red-500 truncate" title={l.errorMessage}>
                          {l.errorMessage}
                        </span>
                        {l.targetId && (
                          <button
                            type="button"
                            disabled={retryingId === l.targetId}
                            onClick={() => void handleRetry(l.targetId!)}
                            className="shrink-0 px-2 py-0.5 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RefreshCw className="h-3 w-3" />
                            <span>重试</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-[var(--fg-muted)] font-mono">
                        HTTP {l.httpStatus ?? 200}
                      </span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
