'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, Sparkles, TrendingUp, X } from 'lucide-react';
import type { LivePopupPayload } from '@/lib/live-monitor-types';
import { formatNumber } from '@/lib/format';
import { useLiveMonitor } from './LiveMonitorProvider';

function LiveToastCard({
  toast,
  onDismiss,
  onNavigate,
}: {
  toast: LivePopupPayload;
  onDismiss: (id: string) => void;
  onNavigate: (route: string, id: string) => void;
}) {
  const [mounted, setMounted] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [progress, setProgress] = useState(1);
  const durationMs = Math.max(4, toast.durationSec || 10) * 1000;
  const remainingRef = useRef(durationMs);
  const lastTickRef = useRef(0);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  useEffect(() => {
    lastTickRef.current = performance.now();
    let frameId = 0;

    function tick(now: number) {
      const dt = now - lastTickRef.current;
      lastTickRef.current = now;
      if (!hovering && !document.hidden) {
        remainingRef.current = Math.max(0, remainingRef.current - dt);
        setProgress(remainingRef.current / durationMs);
      }
      if (remainingRef.current <= 0) {
        onDismiss(toast.id);
        return;
      }
      frameId = requestAnimationFrame(tick);
    }

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [hovering, durationMs, toast.id, onDismiss]);

  const accentGradient =
    toast.severity === 'celebration'
      ? 'from-amber-500 via-yellow-400 to-emerald-400'
      : toast.severity === 'info'
        ? 'from-sky-400 via-indigo-400 to-teal-400'
        : 'from-emerald-500 via-teal-400 to-sky-400';

  const badgeTone =
    toast.severity === 'celebration'
      ? 'border-amber-500/35 bg-amber-500/15 text-amber-500 dark:text-amber-400'
      : toast.severity === 'info'
        ? 'border-sky-500/35 bg-sky-500/15 text-sky-600 dark:text-sky-400'
        : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400';

  const showCompletedFallback =
    toast.todayDownloads === 0 && toast.latestCompletedDayDownloads > 0;

  return (
    <div
      data-mounted={mounted ? 'true' : 'false'}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => {
        lastTickRef.current = performance.now();
        setHovering(false);
      }}
      onClick={() => onNavigate(toast.targetRoute || '/', toast.id)}
      role="status"
      className="live-toast pointer-events-auto w-[360px] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md shadow-2xl overflow-hidden cursor-pointer hover:border-emerald-500/40"
    >
      <div className={`h-[3px] w-full bg-gradient-to-r ${accentGradient}`} />
      <div className="p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badgeTone}`}
            >
              {toast.severity === 'celebration' ? (
                <Sparkles className="h-3 w-3 shrink-0" />
              ) : (
                <TrendingUp className="h-3 w-3 shrink-0" />
              )}
              <span className="truncate">{toast.badgeText}</span>
            </span>
            <span className="text-[10px] font-mono text-[var(--fg-muted)]">
              {new Date(toast.createdAtMs).toLocaleTimeString('zh-CN', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss(toast.id);
            }}
            aria-label="关闭通知"
            className="h-6 w-6 rounded-md inline-flex items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="space-y-0.5">
          <div className="text-[13px] font-semibold leading-snug truncate">{toast.title}</div>
          <div className="text-[11px] text-[var(--fg-muted)] truncate">{toast.subtitle}</div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/70 px-2.5 py-2">
            <div className="text-[10px] text-[var(--fg-muted)]">截止目前累计</div>
            <div className="flex items-baseline gap-1.5 mt-0.5">
              <span className="text-sm font-bold font-mono tabular-nums">
                {formatNumber(toast.totalCumulative)}
              </span>
              {toast.deltaDownloads > 0 && (
                <span className="text-[10px] font-mono font-semibold px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-500">
                  +{formatNumber(toast.deltaDownloads)}
                </span>
              )}
            </div>
            <div className="text-[10px] font-mono text-[var(--fg-muted)] mt-0.5">
              ★ {formatNumber(toast.totalStars)}
              {toast.deltaStars > 0 ? ` (+${formatNumber(toast.deltaStars)})` : ''}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/70 px-2.5 py-2">
            <div className="flex items-center justify-between text-[10px] text-[var(--fg-muted)]">
              <span>{showCompletedFallback ? '最新日增' : '今日新增'}</span>
              {showCompletedFallback && (
                <span className="px-1 rounded bg-[var(--surface-muted)] font-mono text-[9px]">
                  {toast.latestCompletedDayDate?.slice(5) ?? '昨日'}
                </span>
              )}
            </div>
            <div className="text-sm font-bold font-mono tabular-nums text-emerald-500 mt-0.5">
              +
              {formatNumber(
                showCompletedFallback
                  ? toast.latestCompletedDayDownloads
                  : toast.todayDownloads
              )}
            </div>
            <div className="text-[10px] font-mono text-[var(--fg-muted)] mt-0.5">
              {showCompletedFallback
                ? '今日实时 +0'
                : toast.latestCompletedDayDownloads > 0
                  ? `昨日 +${formatNumber(toast.latestCompletedDayDownloads)}`
                  : '实时增量监控'}
            </div>
          </div>
        </div>

        {toast.highlights.length > 0 && (
          <div className="space-y-1">
            {toast.highlights.slice(0, 3).map((hl) => (
              <div
                key={hl.targetId}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-[var(--surface-muted)]/60 text-[11px]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: hl.platformColor }}
                  />
                  <span className="truncate font-mono text-[11px]">{hl.identifier}</span>
                </div>
                <span className="font-mono font-semibold text-emerald-500 shrink-0">
                  {hl.deltaDownloads > 0
                    ? `+${formatNumber(hl.deltaDownloads)}`
                    : hl.deltaStars > 0
                      ? `★ +${formatNumber(hl.deltaStars)}`
                      : hl.newVersion
                        ? `v${hl.newVersion}`
                        : hl.newRank
                          ? `#${hl.newRank}`
                          : '已更新'}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between text-[10px] text-[var(--fg-muted)] pt-0.5">
          <span>PulseDeck 实时监控</span>
          <span className="inline-flex items-center gap-0.5">
            <span>点击查看详情</span>
            <ArrowUpRight className="h-3 w-3" />
          </span>
        </div>
      </div>

      <div className="h-0.5 w-full bg-[var(--surface-muted)] overflow-hidden">
        <div
          className="h-full w-full bg-emerald-500/70 origin-left"
          style={{ transform: `scaleX(${progress.toFixed(4)})` }}
        />
      </div>
    </div>
  );
}

export function LivePopupToaster() {
  const router = useRouter();
  const { toasts, dismissToast } = useLiveMonitor();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2.5 pointer-events-none"
    >
      {toasts.map((t) => (
        <LiveToastCard
          key={t.id}
          toast={t}
          onDismiss={dismissToast}
          onNavigate={(route, id) => {
            dismissToast(id);
            router.push(route);
          }}
        />
      ))}
    </div>
  );
}
