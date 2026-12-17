'use client';

import React, { Suspense, useState, useSyncExternalStore } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Award, Check, Copy, Download, Image as ImageIcon } from 'lucide-react';
import {
  ProjectSmartSelect,
  type ProjectSelectOption,
} from '@/components/shared/ProjectSmartSelect';

type ProjectOpt = ProjectSelectOption;

const COLOR_PRESETS = [
  { label: 'Emerald', value: '#10B981' },
  { label: 'Sky', value: '#0EA5E9' },
  { label: 'Rose', value: '#E11D48' },
  { label: 'Violet', value: '#8B5CF6' },
  { label: 'Amber', value: '#D97706' },
  { label: 'Blue', value: '#2563EB' },
];

function BadgesContent() {
  const searchParams = useSearchParams();
  const initialSlug = searchParams.get('slug') || 'all';

  const [slug, setSlug] = useState(initialSlug);
  const [metric, setMetric] = useState<'total' | '30d' | '7d' | 'today'>('total');
  const [style, setStyle] = useState<'flat' | 'for-the-badge'>('flat');
  const [color, setColor] = useState('#10B981');
  const [customLabel, setCustomLabel] = useState('');
  const [cardTheme, setCardTheme] = useState<'dark' | 'light'>('dark');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => 'http://localhost:3000'
  );

  const projQuery = useQuery<{ projects: ProjectOpt[] }>({
    queryKey: ['badge-projects'],
    queryFn: async () => {
      const res = await fetch('/api/projects');
      if (!res.ok) throw new Error('Failed to load projects');
      return res.json();
    },
  });

  const qs = new URLSearchParams({ metric, style, color });
  if (customLabel.trim()) qs.set('label', customLabel.trim());

  const badgePath = `/api/badge/${encodeURIComponent(slug)}?${qs.toString()}`;
  const fullBadgeUrl = `${origin}${badgePath}`;
  const cardPath = `/api/card/${encodeURIComponent(slug)}?theme=${cardTheme}`;
  const fullCardUrl = `${origin}${cardPath}`;
  const targetLink = slug === 'all' ? origin : `${origin}/projects/${slug}`;
  const markdownCode = `[![Downloads](${fullBadgeUrl})](${targetLink})`;
  const cardMarkdownCode = `[![PulseDeck Stats](${fullCardUrl})](${targetLink})`;
  const htmlCode = `<a href="${targetLink}"><img src="${fullBadgeUrl}" alt="Downloads" /></a>`;

  async function handleDownloadCardPng() {
    const res = await fetch(cardPath);
    const svgText = await res.text();
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, 1280, 480);
        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `pulsedeck-${slug}-card.png`;
        a.click();
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  }

  async function copyText(key: string, val: string) {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <div className="space-y-4 max-w-4xl mx-auto">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Award className="h-4 w-4 text-brand-text" />
            <span>README 动态 SVG 徽章与数据导出工坊</span>
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            生成可直接嵌入 GitHub README.md 的实时聚合下载量徽章（自动防重、边缘缓存）。
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
          <h2 className="text-sm font-semibold">徽章参数配置</h2>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">监控范围 (Project)</label>
            <ProjectSmartSelect
              projects={projQuery.data?.projects ?? []}
              value={slug}
              onChange={setSlug}
              valueKey="slug"
              allOptionValue="all"
              allOptionLabel="全部项目聚合总量 (all)"
              ariaLabel="选择徽章监控项目"
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-xs text-[var(--fg-muted)]">统计指标</label>
              <select
                value={metric}
                onChange={(e) => setMetric(e.target.value as typeof metric)}
                className="w-full h-9 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
              >
                <option value="total">累计总下载 (total)</option>
                <option value="30d">近 30 日 (30d)</option>
                <option value="7d">近 7 日 (7d)</option>
                <option value="today">最新单日 (today)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[var(--fg-muted)]">徽章样式</label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as typeof style)}
                className="w-full h-9 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
              >
                <option value="flat">Flat (经典 20px)</option>
                <option value="for-the-badge">For The Badge (28px)</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-[var(--fg-muted)]">自定义左侧文案（可选）</label>
            <input
              type="text"
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              placeholder="留空则使用默认项目名..."
              className="w-full h-9 px-3 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[var(--fg-muted)]">主题色</label>
            <div className="flex flex-wrap gap-2">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => setColor(c.value)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs border cursor-pointer ${
                    color === c.value
                      ? 'border-[var(--fg)] bg-[var(--surface-muted)]'
                      : 'border-[var(--border)]'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: c.value }}
                  />
                  <span>{c.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
          <h2 className="text-sm font-semibold">实时预览与嵌入代码</h2>

          <div className="h-24 rounded-md border border-dashed border-[var(--border)] bg-[var(--bg)] flex items-center justify-center p-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={badgePath} alt="PulseDeck Badge Preview" />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--fg-muted)]">Markdown (GitHub README)</span>
              <button
                type="button"
                onClick={() => void copyText('md', markdownCode)}
                className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
              >
                {copiedKey === 'md' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'md' ? '已复制' : '复制'}</span>
              </button>
            </div>
            <pre className="p-2.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px] font-mono overflow-x-auto">
              {markdownCode}
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--fg-muted)]">HTML</span>
              <button
                type="button"
                onClick={() => void copyText('html', htmlCode)}
                className="inline-flex items-center gap-1 text-brand-text hover:underline cursor-pointer"
              >
                {copiedKey === 'html' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'html' ? '已复制' : '复制'}</span>
              </button>
            </div>
            <pre className="p-2.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px] font-mono overflow-x-auto">
              {htmlCode}
            </pre>
          </div>

          <div className="pt-2 border-t border-[var(--border)] flex flex-wrap items-center gap-2">
            <span className="text-xs text-[var(--fg-muted)] mr-auto">全量原始数据导出：</span>
            <a
              href="/api/export?format=csv"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV 报表</span>
            </a>
            <a
              href="/api/export?format=json"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs border border-[var(--border)] hover:bg-[var(--surface-muted)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>JSON 报表</span>
            </a>
          </div>
        </div>
      </div>

      {/* Shareable 640x240 Rich Analytics Card */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-brand-text" />
              <span>高清数据战报分享卡片 (640×240 SVG / 2x PNG)</span>
            </h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              可嵌入 GitHub README 展示总下载量、30 日趋势、GitHub Stars、dsh-market 排名与渠道占比，或导出 1280×480 高清 PNG 发朋友圈/社群。
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <div className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5">
              <button
                type="button"
                onClick={() => setCardTheme('dark')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  cardTheme === 'dark' ? 'bg-[var(--surface-muted)] font-medium' : 'text-[var(--fg-muted)]'
                }`}
              >
                Dark
              </button>
              <button
                type="button"
                onClick={() => setCardTheme('light')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  cardTheme === 'light' ? 'bg-[var(--surface-muted)] font-medium' : 'text-[var(--fg-muted)]'
                }`}
              >
                Light
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleDownloadCardPng()}
              className="h-8 px-3 rounded-md bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>下载 2x PNG</span>
            </button>
          </div>
        </div>

        <div className="rounded-md border border-dashed border-[var(--border)] bg-[var(--bg)] p-4 flex justify-center overflow-x-auto">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cardPath}
            alt="PulseDeck Share Card Preview"
            className="max-w-full h-auto"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[var(--fg-muted)]">战报卡片 Markdown</span>
            <button
              type="button"
              onClick={() => void copyText('cardMd', cardMarkdownCode)}
              className="inline-flex items-center gap-1 text-emerald-500 hover:underline cursor-pointer"
            >
              {copiedKey === 'cardMd' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'cardMd' ? '已复制' : '复制'}</span>
            </button>
          </div>
          <pre className="p-2.5 rounded bg-[var(--bg)] border border-[var(--border)] text-[11px] font-mono overflow-x-auto">
            {cardMarkdownCode}
          </pre>
        </div>
      </div>
    </div>
  );
}

export default function BadgesPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-xs text-[var(--fg-muted)]">加载徽章工坊...</div>}>
      <BadgesContent />
    </Suspense>
  );
}
