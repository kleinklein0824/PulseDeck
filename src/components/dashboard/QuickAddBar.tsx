'use client';

import React, { useMemo, useState } from 'react';
import { Link2, Sparkles } from 'lucide-react';
import { parseMultiSourceInput } from '@/collectors/url-parser';
import { PLATFORM_COLORS, type PlatformType } from '@/collectors/types';

interface QuickAddBarProps {
  onOpenDiscovery: (initialQuery: string) => void;
}

export function QuickAddBar({ onOpenDiscovery }: QuickAddBarProps) {
  const [input, setInput] = useState('');
  const parsed = useMemo(() => parseMultiSourceInput(input), [input]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onOpenDiscovery(input.trim());
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 flex flex-col gap-2"
    >
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="flex items-center gap-2 text-xs text-[var(--fg-muted)] shrink-0">
          <Link2 className="h-3.5 w-3.5 text-brand-text" />
          <span className="font-medium text-[var(--fg)]">快速接入项目地址</span>
        </div>

        <div className="flex-1 flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="粘贴 GitHub / dsh-market / npm / npmmirror / VS Code 链接，或输入 dsh plugin add xxx..."
            className="flex-1 h-8 px-3 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)] focus:outline-none focus:ring-1 focus:ring-brand-ring"
          />
          <button
            type="submit"
            className="h-8 px-3 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{input.trim() ? '立即识别并接入' : '批量粘贴接入'}</span>
          </button>
        </div>
      </div>

      {parsed.chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-[var(--fg-muted)]">已识别地址：</span>
          {parsed.chips.map((c) => {
            const color = PLATFORM_COLORS[c.platform as PlatformType] ?? '#10B981';
            return (
              <span
                key={`${c.platform}:${c.identifier}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono border"
                style={{
                  borderColor: `${color}44`,
                  backgroundColor: `${color}14`,
                  color,
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: color }}
                />
                <span>{c.label}</span>
              </span>
            );
          })}
        </div>
      )}
    </form>
  );
}
