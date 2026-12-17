'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Palette, SlidersHorizontal } from 'lucide-react';
import { HeaderIconTooltip } from '@/components/layout/TopNav';
import { ColorPaletteStudio } from './ColorPaletteStudio';
import { useThemePalette } from './ThemePaletteProvider';

export function ThemePalettePopover() {
  const { tokens, activePreset } = useThemePalette();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <HeaderIconTooltip
        label={`主题配色盘 · ${activePreset ? activePreset.name : tokens.activeHex}`}
        align="end"
      >
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label="打开主题配色盘"
          className={`h-8 inline-flex items-center gap-1.5 px-2 rounded-md border shrink-0 active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-150 ease-out cursor-pointer ${
            open
              ? 'border-brand-border bg-brand-soft text-[var(--fg)]'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
          }`}
        >
          <span
            className="h-3 w-3 rounded-full border border-black/15 dark:border-white/25 shrink-0"
            style={{ backgroundColor: tokens.brand }}
          />
          <Palette className="h-3.5 w-3.5 shrink-0" />
        </button>
      </HeaderIconTooltip>

      {open && (
        <div
          role="dialog"
          aria-label="主题颜色与自定义配色盘"
          className="apple-popover absolute right-0 top-[calc(100%+8px)] z-50 w-[360px] max-w-[calc(100vw-24px)] rounded-xl p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <div>
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Palette className="h-3.5 w-3.5 text-brand-text" />
                <span>主题配色工作坊</span>
              </div>
              <p className="text-[10px] text-[var(--fg-muted)] mt-0.5">
                参考 Apple HIG 与 Google Material 3 色阶自动生成高对比度语义色
              </p>
            </div>
            <Link
              href="/settings#appearance"
              onClick={() => setOpen(false)}
              className="text-[10px] text-brand-text hover:underline inline-flex items-center gap-1 shrink-0"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>完整面板</span>
            </Link>
          </div>

          <ColorPaletteStudio compact />
        </div>
      )}
    </div>
  );
}
