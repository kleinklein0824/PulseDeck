'use client';

import React, { useMemo, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import {
  Check,
  Laptop,
  Moon,
  Palette,
  Pipette,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
} from 'lucide-react';
import {
  hexToHsv,
  hsvToHex,
  normalizeHex,
  resolveThemeTokens,
  THEME_PRESETS,
} from '@/lib/theme-palette';
import { useThemePalette } from './ThemePaletteProvider';

const INSPIRATION_COLORS = [
  '#007AFF',
  '#1A73E8',
  '#5856D6',
  '#34A853',
  '#D92D55',
  '#0EA5E9',
  '#8B5CF6',
  '#F59E0B',
];

interface EyeDropperResult {
  sRGBHex: string;
}

declare global {
  interface Window {
    EyeDropper?: new () => { open: () => Promise<EyeDropperResult> };
  }
}

export function ColorPaletteStudio({
  compact = false,
  onAfterAction,
}: {
  compact?: boolean;
  onAfterAction?: () => void;
}) {
  const { theme, setTheme } = useTheme();
  const {
    state,
    tokens,
    isDark,
    selectPreset,
    setCustomHex,
    setSurfaceTint,
    resetDefault,
  } = useThemePalette();

  const [hexDraft, setHexDraft] = useState<string | null>(null);
  const svPadRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);

  const activeHex = tokens.activeHex;
  const hsv = useMemo(() => hexToHsv(activeHex), [activeHex]);
  const displayHexInput = hexDraft ?? activeHex;
  const supportsEyeDropper =
    typeof window !== 'undefined' && typeof window.EyeDropper === 'function';

  function updateFromSvPointer(clientX: number, clientY: number) {
    const el = svPadRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const s = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const v = Math.max(0, Math.min(100, (1 - (clientY - rect.top) / rect.height) * 100));
    const next = hsvToHex(hsv.h, s, v);
    setHexDraft(null);
    setCustomHex(next);
  }

  function updateFromHuePointer(clientX: number) {
    const el = hueBarRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const h = Math.max(0, Math.min(359, ((clientX - rect.left) / rect.width) * 360));
    const next = hsvToHex(h, Math.max(12, hsv.s), Math.max(22, hsv.v));
    setHexDraft(null);
    setCustomHex(next);
  }

  async function handleEyeDropper() {
    if (!window.EyeDropper) return;
    try {
      const dropper = new window.EyeDropper();
      const result = await dropper.open();
      if (result?.sRGBHex) {
        setHexDraft(null);
        setCustomHex(result.sRGBHex);
      }
    } catch {
      // User cancelled eyedropper
    }
  }

  function handleRandomInspiration() {
    const currentNorm = activeHex.toUpperCase();
    const candidates = INSPIRATION_COLORS.filter((c) => c !== currentNorm);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] ?? '#007AFF';
    setHexDraft(null);
    setCustomHex(pick);
  }

  return (
    <div className={compact ? 'space-y-3.5 text-xs' : 'space-y-4 text-xs'}>
      {/* 1. Light / Dark / System Segmented Control (Apple macOS style) */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--fg-muted)]">外观模式</span>
        <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {[
            { id: 'light', label: '浅色', icon: Sun },
            { id: 'dark', label: '深色', icon: Moon },
            { id: 'system', label: '跟随系统', icon: Laptop },
          ].map((opt) => {
            const Icon = opt.icon;
            const active = (theme ?? 'dark') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTheme(opt.id)}
                className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--fg)] shadow-xs border border-[var(--border)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Curated Apple & Google Presets */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-[var(--fg-muted)]">
            Apple / Google 灵感预设配色 ({THEME_PRESETS.length})
          </span>
          <span className="text-[10px] font-mono text-[var(--fg-muted)]">
            {state.mode === 'preset' ? '预设模式' : '自由取色'}
          </span>
        </div>

        <div
          className={
            compact
              ? 'grid grid-cols-2 gap-1.5'
              : 'grid grid-cols-2 sm:grid-cols-4 gap-2'
          }
        >
          {THEME_PRESETS.map((preset) => {
            const selected = state.mode === 'preset' && state.presetId === preset.id;
            const primary = isDark ? preset.darkHex : preset.lightHex;
            const previewTokens = resolveThemeTokens(
              {
                ...state,
                mode: 'preset',
                presetId: preset.id,
              },
              isDark
            );
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setHexDraft(null);
                  selectPreset(preset.id);
                }}
                className={`group text-left rounded-lg border px-2.5 py-2 transition-all active:scale-[0.98] cursor-pointer ${
                  selected
                    ? 'border-brand-border bg-brand-soft shadow-xs'
                    : 'border-[var(--border)] bg-[var(--bg)]/70 hover:bg-[var(--surface-muted)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="relative h-4 w-5 shrink-0 flex items-center">
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/15 dark:border-white/20"
                        style={{ backgroundColor: previewTokens.bg }}
                        title="全局背景底色"
                      />
                      <span
                        className="-ml-1.5 h-4 w-4 rounded-full border border-black/10 dark:border-white/15 flex items-center justify-center shadow-xs"
                        style={{
                          background: `linear-gradient(135deg, ${primary} 55%, ${preset.secondaryHex} 100%)`,
                        }}
                      >
                        {selected && (
                          <Check
                            className="h-2.5 w-2.5"
                            style={{ color: tokens.brandFg }}
                          />
                        )}
                      </span>
                    </span>
                    <span className="font-medium truncate text-[11px] text-[var(--fg)]">
                      {preset.name}
                    </span>
                  </div>
                  <span className="text-[9px] font-mono px-1 py-0.2 rounded border border-[var(--border)] text-[var(--fg-muted)] shrink-0">
                    {preset.inspiration}
                  </span>
                </div>
                {!compact && (
                  <p className="text-[10px] text-[var(--fg-muted)] mt-1 truncate">
                    {preset.subtitle}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Interactive Custom Color Picker (HSV Pad + Hue Slider + HEX + EyeDropper) */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium flex items-center gap-1.5">
            <Palette className="h-3.5 w-3.5 text-brand-text" />
            <span>自由配色盘（实时自定义主色）</span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleRandomInspiration}
              className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1 cursor-pointer"
              title="随机推荐高质感配色"
            >
              <Sparkles className="h-3 w-3 text-brand-text" />
              <span>灵感</span>
            </button>
            {supportsEyeDropper && (
              <button
                type="button"
                onClick={() => void handleEyeDropper()}
                className="h-6 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[10px] text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1 cursor-pointer"
                title="屏幕吸管取色"
              >
                <Pipette className="h-3 w-3" />
                <span>吸管</span>
              </button>
            )}
          </div>
        </div>

        {/* 2D Saturation/Value Picker Pad */}
        <div
          ref={svPadRef}
          role="slider"
          aria-label="饱和度与明度色盘"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(hsv.s)}
          aria-valuetext={activeHex}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            updateFromSvPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) {
              updateFromSvPointer(e.clientX, e.clientY);
            }
          }}
          className="relative w-full h-28 rounded-md overflow-hidden border border-[var(--border)] cursor-crosshair touch-none select-none"
          style={{
            backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
            backgroundImage:
              'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #FFFFFF, transparent)',
          }}
        >
          <span
            aria-hidden="true"
            className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)] pointer-events-none"
            style={{
              left: `${hsv.s}%`,
              top: `${100 - hsv.v}%`,
              backgroundColor: activeHex,
            }}
          />
        </div>

        {/* Rainbow Hue Slider */}
        <div
          ref={hueBarRef}
          role="slider"
          aria-label="色相调节条"
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(hsv.h)}
          tabIndex={0}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            updateFromHuePointer(e.clientX);
          }}
          onPointerMove={(e) => {
            if (e.buttons === 1) {
              updateFromHuePointer(e.clientX);
            }
          }}
          className="relative h-3.5 w-full rounded-full border border-[var(--border)] cursor-ew-resize touch-none select-none"
          style={{
            background:
              'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
          }}
        >
          <span
            aria-hidden="true"
            className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.45)] pointer-events-none"
            style={{
              left: `${(hsv.h / 360) * 100}%`,
              backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
            }}
          />
        </div>

        {/* HEX Input & Recent Swatches */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5">
            <span
              className="h-7 w-7 rounded-md border border-[var(--border)] shrink-0 shadow-xs"
              style={{ backgroundColor: activeHex }}
            />
            <input
              type="text"
              value={displayHexInput}
              onChange={(e) => {
                const raw = e.target.value;
                setHexDraft(raw);
                const valid = normalizeHex(raw);
                if (valid) {
                  setCustomHex(valid);
                }
              }}
              onBlur={() => setHexDraft(null)}
              placeholder="#007AFF"
              aria-label="十六进制主题色值"
              className="w-24 h-7 px-2 rounded-md text-[11px] font-mono bg-[var(--surface)] border border-[var(--border)] focus:outline-none focus:ring-1 focus:ring-brand-ring"
            />
          </div>

          <div className="flex items-center gap-1">
            {state.recentColors.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  setHexDraft(null);
                  setCustomHex(hex);
                }}
                title={`使用最近颜色 ${hex}`}
                aria-label={`使用最近颜色 ${hex}`}
                className={`h-5 w-5 rounded-full border transition-transform hover:scale-110 cursor-pointer ${
                  state.mode === 'custom' && activeHex === hex
                    ? 'border-[var(--fg)] ring-2 ring-brand-ring'
                    : 'border-black/15 dark:border-white/20'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        </div>
      </div>

      {/* 4. Full-Canvas Surface Atmosphere Toggle + Live WCAG Preview */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[var(--fg-muted)]">全局背景融合度</span>
          <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
            {[
              { id: 'neutral' as const, label: '极简中性' },
              { id: 'tinted' as const, label: '沉浸融合' },
              { id: 'vibrant' as const, label: '氛围浓彩' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSurfaceTint(t.id)}
                className={`h-6 px-2 rounded-md text-[10px] font-medium transition-colors cursor-pointer ${
                  state.surfaceTint === t.id
                    ? 'bg-[var(--surface)] text-[var(--fg)] border border-[var(--border)] shadow-xs'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]"
          title="主按钮文字与背景的 WCAG 对比度"
        >
          <ShieldCheck className="h-3 w-3 text-emerald-500" />
          <span>
            对比度 {tokens.contrastRatio}:1 · {tokens.wcagLevel}
          </span>
        </span>
      </div>

      {/* 5. Mini Tactile Canvas + Card Live Preview & Reset */}
      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 flex items-center justify-between gap-2">
        <div className="rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 flex items-center gap-2 shadow-[var(--card-shadow)]">
          <span className="text-[10px] text-[var(--fg-muted)]">卡片</span>
          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-brand text-brand-fg">
            主操作
          </span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium border border-brand-border bg-brand-soft text-brand-text">
            高亮徽标
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            setHexDraft(null);
            resetDefault();
            onAfterAction?.();
          }}
          className="h-7 px-2.5 rounded-md text-[11px] border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <RotateCcw className="h-3 w-3" />
          <span>恢复默认</span>
        </button>
      </div>
    </div>
  );
}
