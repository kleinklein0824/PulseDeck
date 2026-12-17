'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  BellRing,
  CheckCheck,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '@/lib/format';
import { useLiveMonitor } from './LiveMonitorProvider';

const INTERVAL_OPTIONS = [1, 3, 5, 10, 15, 30, 60];

function formatCountdown(nextPollAtMs: number | null, nowMs: number): string {
  if (!nextPollAtMs) return '--:--';
  const sec = Math.max(0, Math.ceil((nextPollAtMs - nowMs) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LiveMonitorWidget() {
  const router = useRouter();
  const {
    config,
    summary,
    events,
    unreadCount,
    isPolling,
    isPaused,
    nextPollAtMs,
    recentDelta,
    triggerNow,
    togglePause,
    updateConfig,
    previewPopup,
    markAllRead,
  } = useLiveMonitor();

  const [open, setOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activeLive = config.enabled && !isPaused;
  const hasRecentFlash = Boolean(
    recentDelta &&
      recentDelta.downloads > 0 &&
      nowMs - recentDelta.timestamp < 5 * 60 * 1000
  );

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="打开实时监控雷达中心"
        className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs border whitespace-nowrap shrink-0 active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-150 ease-out cursor-pointer ${
          isPolling
            ? 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400'
            : activeLive
              ? 'border-brand-border bg-brand-soft text-brand-text hover:opacity-90'
              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
        }`}
      >
        {isPolling ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
        ) : (
          <span className="relative flex h-2 w-2 shrink-0">
            {activeLive && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                activeLive ? 'bg-brand' : 'bg-zinc-400'
              }`}
            />
          </span>
        )}

        <span className="font-mono text-[11px] font-medium">
          {isPolling
            ? '刷新中'
            : !config.enabled || isPaused
              ? '已暂停'
              : `LIVE ${formatCountdown(nextPollAtMs, nowMs)}`}
        </span>

        {hasRecentFlash && recentDelta && (
          <span className="hidden sm:inline-flex items-center px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-500 font-mono text-[10px] font-semibold">
            +{formatCompactNumber(recentDelta.downloads)}↑
          </span>
        )}

        {unreadCount > 0 && (
          <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-zinc-950 font-mono text-[10px] font-bold">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="实时监控雷达中心"
          style={{ transformOrigin: 'top right' }}
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[370px] max-w-[calc(100vw-24px)] rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden"
        >
          {/* Header */}
          <div className="px-3.5 py-3 border-b border-[var(--border)] flex items-center justify-between gap-2 bg-[var(--bg)]/60">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-brand-text" />
              <div>
                <div className="text-xs font-semibold">实时脉冲监控雷达</div>
                <div className="text-[10px] font-mono text-[var(--fg-muted)]">
                  {isPolling
                    ? '正在轮询全平台最新数据...'
                    : activeLive
                      ? `每 ${config.pollIntervalMinutes} 分钟轮询 · 下次 ${formatCountdown(nextPollAtMs, nowMs)}`
                      : '后台自动轮询已暂停'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void updateConfig({ soundEnabled: !config.soundEnabled })}
                title={config.soundEnabled ? '关闭提示音' : '开启提示音'}
                className="h-7 w-7 rounded-md border border-[var(--border)] bg-[var(--surface)] inline-flex items-center justify-center text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                aria-label="切换提示音"
              >
                {config.soundEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-emerald-500" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => void togglePause()}
                title={isPaused ? '恢复自动轮询' : '暂停自动轮询'}
                className="h-7 px-2 rounded-md border border-[var(--border)] bg-[var(--surface)] inline-flex items-center gap-1 text-[11px] hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                {isPaused ? (
                  <>
                    <Play className="h-3 w-3 text-emerald-500" />
                    <span>恢复</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3 w-3 text-amber-500" />
                    <span>暂停</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Live Summary Strip */}
          {summary && (
            <div className="grid grid-cols-3 gap-2 p-3 border-b border-[var(--border)] bg-[var(--surface-muted)]/35">
              <div>
                <div className="text-[10px] text-[var(--fg-muted)]">截止目前累计</div>
                <div className="text-xs font-semibold font-mono tabular-nums mt-0.5">
                  {formatNumber(summary.totalCumulative)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--fg-muted)]">
                  {summary.todayDownloads === 0 && summary.latestCompletedDayDownloads > 0
                    ? '最新日增'
                    : '今日新增'}
                </div>
                <div className="text-xs font-semibold font-mono tabular-nums text-emerald-500 mt-0.5">
                  +
                  {formatNumber(
                    summary.todayDownloads > 0
                      ? summary.todayDownloads
                      : summary.latestCompletedDayDownloads
                  )}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--fg-muted)]">GitHub Stars</div>
                <div className="text-xs font-semibold font-mono tabular-nums mt-0.5">
                  ★ {formatNumber(summary.totalStars)}
                </div>
              </div>
            </div>
          )}

          {/* Quick Controls */}
          <div className="p-3 border-b border-[var(--border)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[var(--fg-muted)]">轮询频率</span>
              <div className="flex flex-wrap items-center gap-1">
                {INTERVAL_OPTIONS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => void updateConfig({ enabled: true, pollIntervalMinutes: mins })}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                      config.pollIntervalMinutes === mins && config.enabled
                        ? 'border-brand-border bg-brand-soft text-brand-text font-semibold'
                        : 'border-[var(--border)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {mins}m
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isPolling}
                onClick={() => void triggerNow(true)}
                className="h-8 px-2.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isPolling ? 'animate-spin' : ''}`} />
                <span>{isPolling ? '正在刷新...' : '立即刷新播报'}</span>
              </button>
              <button
                type="button"
                onClick={() => void previewPopup()}
                className="h-8 px-2.5 rounded-md text-xs font-medium border border-[var(--border)] hover:bg-[var(--surface-muted)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <BellRing className="h-3.5 w-3.5 text-amber-500" />
                <span>测试战报弹窗</span>
              </button>
            </div>
          </div>

          {/* Activity Timeline */}
          <div className="px-3 py-2 flex items-center justify-between border-b border-[var(--border)] bg-[var(--bg)]/40">
            <span className="text-[11px] font-medium flex items-center gap-1.5">
              <Activity className="h-3.5 w-3.5 text-brand-text" />
              <span>实时变动动态 ({events.length})</span>
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllRead()}
                className="text-[11px] text-brand-text hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCheck className="h-3 w-3" />
                <span>全部已读</span>
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border)]">
            {events.length === 0 ? (
              <div className="py-8 px-4 text-center text-xs text-[var(--fg-muted)] space-y-1">
                <p>暂无实时变动记录</p>
                <p className="text-[11px]">每次启动同步或轮询捕获下载量上升时将自动记录于此。</p>
              </div>
            ) : (
              events.map((ev) => (
                <button
                  key={ev.id}
                  type="button"
                  onClick={() => {
                    if (!ev.isRead) {
                      void markAllRead([ev.id]);
                    }
                    const route = ev.details?.targetRoute || '/';
                    setOpen(false);
                    router.push(route);
                  }}
                  className={`w-full text-left px-3 py-2.5 hover:bg-[var(--surface-muted)]/60 transition-colors flex items-start justify-between gap-2.5 cursor-pointer ${
                    !ev.isRead ? 'bg-brand-soft/40' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      {!ev.isRead && (
                        <span className="h-1.5 w-1.5 rounded-full bg-brand shrink-0" />
                      )}
                      {ev.severity === 'celebration' && (
                        <Sparkles className="h-3 w-3 text-amber-500 shrink-0" />
                      )}
                      <span className="text-xs font-medium truncate">{ev.title}</span>
                    </div>
                    <p className="text-[11px] text-[var(--fg-muted)] truncate">{ev.message}</p>
                  </div>
                  <div className="shrink-0 text-right space-y-0.5">
                    {ev.deltaDownloads > 0 && (
                      <div className="text-[11px] font-mono font-semibold text-emerald-500">
                        +{formatCompactNumber(ev.deltaDownloads)}
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-[var(--fg-muted)]">
                      {formatRelativeTime(ev.createdAtMs)}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>

          <div className="px-3 py-2 border-t border-[var(--border)] bg-[var(--bg)]/60 flex items-center justify-between text-[11px]">
            <span className="text-[var(--fg-muted)] font-mono">
              上次更新：{formatRelativeTime(summary?.lastSyncedAt)}
            </span>
            <Link
              href="/settings#live-monitor"
              onClick={() => setOpen(false)}
              className="inline-flex items-center gap-1 text-brand-text hover:underline font-medium"
            >
              <Settings className="h-3 w-3" />
              <span>弹窗与免打扰设置</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
