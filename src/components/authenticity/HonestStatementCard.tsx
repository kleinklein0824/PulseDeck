'use client';

import React, { useState } from 'react';
import { Check, Copy, FileCheck2 } from 'lucide-react';
import type { HonestStatementItem } from '@/lib/authenticity';

export function HonestStatementCard({
  statements,
}: {
  statements: HonestStatementItem[];
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function handleCopy(item: HonestStatementItem) {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopiedId(item.id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === item.id ? null : cur));
      }, 2000);
    } catch {
      // clipboard unavailable
    }
  }

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div>
        <h2 className="text-sm font-semibold flex items-center gap-2">
          <FileCheck2 className="h-4 w-4 text-emerald-500" />
          <span>简历 / README 客观口径生成器</span>
        </h2>
        <p className="text-xs text-[var(--fg-muted)] mt-0.5">
          自动结合当前项目的原始分发量、高信噪比净量、估算实在区间与 GitHub Traffic 独立人数生成可核验的客观表述，避免简历过度包装被追问翻车。
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {statements.map((item) => {
          const isCopied = copiedId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 flex flex-col justify-between gap-2.5"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{item.title}</span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(item)}
                    className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)] text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        <span className="text-emerald-500">已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>复制</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="text-[11px] text-[var(--fg-muted)]">{item.subtitle}</div>
                <p className="text-xs leading-relaxed p-2.5 rounded border border-[var(--border)] bg-[var(--surface)] select-all">
                  {item.content}
                </p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
