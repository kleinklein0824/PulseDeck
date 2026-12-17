'use client';

import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Plus, Send, Trash2 } from 'lucide-react';
import { AdminAuthGate } from '@/components/targets/AdminAuthGate';

interface AlertRuleItem {
  id: string;
  name: string;
  ruleType: string;
  thresholdValue: number;
  channel: string;
  destinationMasked: string;
  cooldownHours: number;
  enabled: boolean;
  lastTriggeredAtMs: number | null;
}

interface DeliveryItem {
  id: string;
  ruleId: string;
  status: string;
  payloadSummary: string;
  errorMessage: string | null;
  sentAtMs: number;
}

export default function AlertsPage() {
  return (
    <AdminAuthGate
      title="告警与里程碑通知配置"
      description="解锁管理员口令后可配置下载量里程碑突破、异常暴跌暴涨及连续同步失败通知。"
    >
      <AlertsManager />
    </AdminAuthGate>
  );
}

function AlertsManager() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [ruleType, setRuleType] = useState<'milestone' | 'spike' | 'drop' | 'sync_failure'>('milestone');
  const [thresholdValue, setThresholdValue] = useState('10000');
  const [channel, setChannel] = useState<'feishu' | 'dingtalk' | 'discord' | 'webhook'>('feishu');
  const [destination, setDestination] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const rulesQuery = useQuery<{ rules: AlertRuleItem[] }>({
    queryKey: ['alert-rules'],
    queryFn: async () => {
      const res = await fetch('/api/alerts');
      if (!res.ok) throw new Error('Failed to load rules');
      return res.json();
    },
  });

  const deliveriesQuery = useQuery<{ deliveries: DeliveryItem[] }>({
    queryKey: ['alert-deliveries'],
    queryFn: async () => {
      const res = await fetch('/api/alerts/deliveries');
      if (!res.ok) throw new Error('Failed to load deliveries');
      return res.json();
    },
  });

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const res = await fetch('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        ruleType,
        thresholdValue: Number(thresholdValue),
        channel,
        destination: destination.trim(),
      }),
    });
    const json = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(json.error || '创建失败');
      return;
    }
    setName('');
    setDestination('');
    setNotice('告警规则已创建。');
    await queryClient.invalidateQueries({ queryKey: ['alert-rules'] });
  }

  async function handleTestPush(id: string) {
    setNotice(null);
    const res = await fetch(`/api/alerts/${id}/test`, { method: 'POST' });
    const json = (await res.json()) as { ok?: boolean; error?: string };
    setNotice(json.ok ? '测试通知发送成功！' : `测试发送失败: ${json.error ?? '未知错误'}`);
    await queryClient.invalidateQueries({ queryKey: ['alert-deliveries'] });
  }

  async function handleDelete(id: string) {
    await fetch(`/api/alerts/${id}`, { method: 'DELETE' });
    await queryClient.invalidateQueries({ queryKey: ['alert-rules'] });
  }

  const rules = rulesQuery.data?.rules ?? [];
  const deliveries = deliveriesQuery.data?.deliveries ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
        <h1 className="text-base font-semibold flex items-center gap-2">
          <Bell className="h-4 w-4 text-brand-text" />
          <span>告警与里程碑通知规则</span>
        </h1>
        <p className="text-xs text-[var(--fg-muted)] mt-0.5">
          支持飞书、钉钉、Discord 与通用 Webhook 推送（自动过滤内网 SSRF 地址与 24h 冷却防抖）。
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3"
      >
        <h2 className="text-sm font-semibold">新建规则</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="规则名称 (如突破 100k)"
            className="h-8 px-2.5 rounded text-xs bg-[var(--bg)] border border-[var(--border)]"
          />
          <select
            value={ruleType}
            onChange={(e) => setRuleType(e.target.value as typeof ruleType)}
            className="h-8 px-2.5 rounded text-xs bg-[var(--bg)] border border-[var(--border)]"
          >
            <option value="milestone">里程碑突破 (累计总量)</option>
            <option value="spike">日增量暴涨 (% vs 7d均值)</option>
            <option value="drop">日增量暴跌 (% vs 7d均值)</option>
            <option value="sync_failure">连续抓取失败 (次数)</option>
          </select>
          <input
            type="number"
            required
            min={1}
            value={thresholdValue}
            onChange={(e) => setThresholdValue(e.target.value)}
            placeholder="阈值"
            className="h-8 px-2.5 rounded text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
          />
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as typeof channel)}
            className="h-8 px-2.5 rounded text-xs bg-[var(--bg)] border border-[var(--border)]"
          >
            <option value="feishu">飞书机器人 Webhook</option>
            <option value="dingtalk">钉钉机器人 Webhook</option>
            <option value="discord">Discord Webhook</option>
            <option value="webhook">通用 JSON Webhook</option>
          </select>
          <input
            type="url"
            required
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            placeholder="https://..."
            className="h-8 px-2.5 rounded text-xs font-mono bg-[var(--bg)] border border-[var(--border)]"
          />
        </div>
        {error && <p className="text-xs text-red-500">{error}</p>}
        {notice && <p className="text-xs text-emerald-500 font-mono">{notice}</p>}
        <button
          type="submit"
          className="h-8 px-3 rounded text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>添加告警规则</span>
        </button>
      </form>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <h2 className="text-sm font-semibold">已配置规则 ({rules.length})</h2>
        {rules.length === 0 ? (
          <p className="text-xs text-[var(--fg-muted)] py-4 text-center">暂无告警规则</p>
        ) : (
          <div className="divide-y divide-[var(--border)]">
            {rules.map((r) => (
              <div
                key={r.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="font-medium flex items-center gap-2">
                    <span>{r.name}</span>
                    <span className="px-1.5 py-0.5 rounded font-mono text-[10px] border border-[var(--border)]">
                      {r.ruleType} ≥ {r.thresholdValue}
                    </span>
                    <span className="px-1.5 py-0.5 rounded font-mono text-[10px] bg-[var(--surface-muted)]">
                      {r.channel}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--fg-muted)]">
                    {r.destinationMasked}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTestPush(r.id)}
                    className="px-2.5 py-1 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="h-3 w-3" />
                    <span>测试推送</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(r.id)}
                    className="p-1 text-[var(--fg-muted)] hover:text-red-500 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2">
        <h2 className="text-sm font-semibold">投递历史 ({deliveries.length})</h2>
        {deliveries.length === 0 ? (
          <p className="text-xs text-[var(--fg-muted)] py-4 text-center">暂无推送记录</p>
        ) : (
          <div className="divide-y divide-[var(--border)] text-xs">
            {deliveries.map((d) => (
              <div key={d.id} className="py-2 flex items-center justify-between gap-2">
                <span className="truncate">{d.payloadSummary}</span>
                <span
                  className={`font-mono text-[10px] shrink-0 ${
                    d.status === 'sent' ? 'text-emerald-500' : 'text-red-500'
                  }`}
                >
                  {d.status} · {new Date(d.sentAtMs).toLocaleString('zh-CN')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
