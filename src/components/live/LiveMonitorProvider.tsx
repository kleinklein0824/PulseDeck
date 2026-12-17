'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAdminAuth } from '@/components/providers';
import {
  DEFAULT_LIVE_MONITOR_CONFIG,
  type CurrentLiveSummary,
  type LiveEventRecord,
  type LiveMonitorConfig,
  type LivePopupPayload,
  type LiveSyncSnapshot,
} from '@/lib/live-monitor-types';
import { playPulseChime } from '@/lib/sound';

export interface RecentDeltaBadge {
  downloads: number;
  stars: number;
  timestamp: number;
}

interface LiveMonitorContextValue {
  config: LiveMonitorConfig;
  summary: CurrentLiveSummary | null;
  events: LiveEventRecord[];
  unreadCount: number;
  isPolling: boolean;
  isPaused: boolean;
  nextPollAtMs: number | null;
  recentDelta: RecentDeltaBadge | null;
  toasts: LivePopupPayload[];
  triggerNow: (forcePopup?: boolean) => Promise<void>;
  togglePause: () => Promise<void>;
  updateConfig: (patch: Partial<LiveMonitorConfig>) => Promise<LiveMonitorConfig | null>;
  previewPopup: () => Promise<void>;
  dismissToast: (id: string) => void;
  markAllRead: (ids?: string[]) => Promise<void>;
  refreshStatus: () => Promise<void>;
}

const LiveMonitorContext = createContext<LiveMonitorContextValue | null>(null);

export function useLiveMonitor() {
  const ctx = useContext(LiveMonitorContext);
  if (!ctx) {
    throw new Error('useLiveMonitor must be used inside LiveMonitorProvider');
  }
  return ctx;
}

export function LiveMonitorProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { authenticated, publicDashboard, loading: authLoading, setLoginModalOpen } = useAdminAuth();

  const [config, setConfig] = useState<LiveMonitorConfig>(DEFAULT_LIVE_MONITOR_CONFIG);
  const [summary, setSummary] = useState<CurrentLiveSummary | null>(null);
  const [events, setEvents] = useState<LiveEventRecord[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isPolling, setIsPolling] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [nextPollAtMs, setNextPollAtMs] = useState<number | null>(null);
  const [recentDelta, setRecentDelta] = useState<RecentDeltaBadge | null>(null);
  const [toasts, setToasts] = useState<LivePopupPayload[]>([]);
  const [statusReady, setStatusReady] = useState(false);

  const browserPollInFlightRef = useRef(false);
  const browserTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const configRef = useRef(config);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  const isElectronDesktop =
    typeof window !== 'undefined' && Boolean(window.pulsedeckDesktop?.isDesktop);

  const pushToast = useCallback((popup: LivePopupPayload) => {
    setToasts((prev) => [popup, ...prev.filter((t) => t.id !== popup.id)].slice(0, 3));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const invalidateDashboardData = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['overview'] }),
      queryClient.invalidateQueries({ queryKey: ['timeseries'] }),
      queryClient.invalidateQueries({ queryKey: ['projects'] }),
      queryClient.invalidateQueries({ queryKey: ['reconcile-lite'] }),
      queryClient.invalidateQueries({ queryKey: ['sync-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['app-settings'] }),
    ]);
  }, [queryClient]);

  const refreshStatus = useCallback(async () => {
    if (!publicDashboard && !authenticated) return;
    try {
      const res = await fetch('/api/live/status?limit=30', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          config: LiveMonitorConfig;
          summary: CurrentLiveSummary;
          events: LiveEventRecord[];
          unreadCount: number;
          syncInProgress?: boolean;
        };
        setConfig(data.config);
        setSummary(data.summary);
        setEvents(data.events);
        setUnreadCount(data.unreadCount);
      }

      if (typeof window !== 'undefined' && window.pulsedeckDesktop?.getLiveMonitorState) {
        const desktopState = await window.pulsedeckDesktop.getLiveMonitorState();
        setIsPolling(desktopState.isPolling);
        setIsPaused(desktopState.isPaused);
        setNextPollAtMs(desktopState.nextPollAtMs);
        if (desktopState.config) setConfig(desktopState.config);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setStatusReady(true);
    }
  }, [publicDashboard, authenticated]);

  useEffect(() => {
    if (authLoading) return;
    const id = setTimeout(() => {
      void refreshStatus();
    }, 0);
    return () => clearTimeout(id);
  }, [authLoading, refreshStatus]);

  // Electron IPC listeners (Electron main process owns polling & startup sync)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.pulsedeckDesktop?.isDesktop) return;

    const unsubSync = window.pulsedeckDesktop.onLiveSyncResult((ev) => {
      setIsPolling(false);
      setIsPaused(ev.isPaused);
      setNextPollAtMs(ev.nextPollAtMs);
      if (ev.config) setConfig(ev.config);
      if (ev.snapshot) {
        setSummary(ev.snapshot);
        if (ev.snapshot.deltaDownloads > 0 || ev.snapshot.deltaStars > 0) {
          setRecentDelta({
            downloads: ev.snapshot.deltaDownloads,
            stars: ev.snapshot.deltaStars,
            timestamp: Date.now(),
          });
        }
      } else if (ev.summary) {
        setSummary(ev.summary);
      }

      void invalidateDashboardData();
      void refreshStatus();

      if (ev.shouldNotify && ev.popup) {
        if (ev.config?.soundEnabled) {
          playPulseChime(ev.popup.kind);
        }
        // Only render in-app toast when popupChannel is explicitly 'in_app' to avoid
        // overlapping with the Electron frameless floating desktop card.
        if (ev.config?.popupChannel === 'in_app') {
          pushToast(ev.popup);
        }
      }
    });

    const unsubNav = window.pulsedeckDesktop.onNavigateRoute((route) => {
      if (route && route.startsWith('/')) {
        router.push(route);
      }
    });

    return () => {
      unsubSync();
      unsubNav();
    };
  }, [invalidateDashboardData, refreshStatus, pushToast, router]);

  const runBrowserPoll = useCallback(
    async (reason: 'startup' | 'poll' | 'manual', forcePopup = false) => {
      if (browserPollInFlightRef.current || !authenticated) return;
      browserPollInFlightRef.current = true;
      setIsPolling(true);
      try {
        const res = await fetch('/api/live/poll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason,
            forceAll: reason !== 'poll',
            forcePopup,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          skipped?: boolean;
          snapshot?: LiveSyncSnapshot | null;
          shouldNotify?: boolean;
          popup?: LivePopupPayload | null;
          config?: LiveMonitorConfig;
        };

        if (data.config) setConfig(data.config);
        if (data.snapshot) {
          setSummary(data.snapshot);
          if (data.snapshot.deltaDownloads > 0 || data.snapshot.deltaStars > 0) {
            setRecentDelta({
              downloads: data.snapshot.deltaDownloads,
              stars: data.snapshot.deltaStars,
              timestamp: Date.now(),
            });
          }
        }

        await invalidateDashboardData();
        await refreshStatus();

        if (data.shouldNotify && data.popup) {
          if ((data.config ?? configRef.current).soundEnabled) {
            playPulseChime(data.popup.kind);
          }
          pushToast(data.popup);
        }
      } finally {
        browserPollInFlightRef.current = false;
        setIsPolling(false);
      }
    },
    [authenticated, invalidateDashboardData, refreshStatus, pushToast]
  );

  // Web/browser mode startup sync & polling timer (skipped inside Electron desktop app)
  useEffect(() => {
    if (isElectronDesktop || !statusReady || !authenticated) return;

    if (
      config.startupAutoSync &&
      typeof window !== 'undefined' &&
      window.sessionStorage.getItem('pulsedeck_startup_synced') !== '1'
    ) {
      window.sessionStorage.setItem('pulsedeck_startup_synced', '1');
      void runBrowserPoll('startup', false);
    }
  }, [isElectronDesktop, statusReady, authenticated, config.startupAutoSync, runBrowserPoll]);

  useEffect(() => {
    if (browserTimerRef.current) {
      clearTimeout(browserTimerRef.current);
      browserTimerRef.current = null;
    }

    if (isElectronDesktop || !statusReady || !authenticated || !config.enabled || isPaused) {
      return;
    }

    let cancelled = false;
    const delayMs = Math.max(1, config.pollIntervalMinutes) * 60 * 1000;

    function schedule() {
      if (cancelled) return;
      const scheduleTarget = Date.now() + delayMs;
      setNextPollAtMs(scheduleTarget);
      browserTimerRef.current = setTimeout(() => {
        void runBrowserPoll('poll', false).finally(() => {
          schedule();
        });
      }, delayMs);
    }

    const kickoff = setTimeout(schedule, 0);

    return () => {
      cancelled = true;
      clearTimeout(kickoff);
      if (browserTimerRef.current) {
        clearTimeout(browserTimerRef.current);
        browserTimerRef.current = null;
      }
    };
  }, [
    isElectronDesktop,
    statusReady,
    authenticated,
    config.enabled,
    config.pollIntervalMinutes,
    isPaused,
    runBrowserPoll,
  ]);

  const triggerNow = useCallback(
    async (forcePopup = true) => {
      if (!authenticated) {
        setLoginModalOpen(true);
        return;
      }
      if (typeof window !== 'undefined' && window.pulsedeckDesktop?.triggerLivePoll) {
        setIsPolling(true);
        try {
          await window.pulsedeckDesktop.triggerLivePoll({
            reason: 'manual',
            forceAll: true,
            forcePopup,
          });
        } finally {
          setIsPolling(false);
        }
        return;
      }
      await runBrowserPoll('manual', forcePopup);
    },
    [authenticated, setLoginModalOpen, runBrowserPoll]
  );

  const togglePause = useCallback(async () => {
    if (typeof window !== 'undefined' && window.pulsedeckDesktop?.toggleLivePause) {
      const next = await window.pulsedeckDesktop.toggleLivePause();
      setIsPaused(next.isPaused);
      setNextPollAtMs(next.nextPollAtMs);
      return;
    }
    setIsPaused((prev) => !prev);
  }, []);

  const updateConfig = useCallback(
    async (patch: Partial<LiveMonitorConfig>): Promise<LiveMonitorConfig | null> => {
      if (!authenticated) {
        setLoginModalOpen(true);
        return null;
      }
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liveMonitor: patch }),
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { liveMonitor?: LiveMonitorConfig };
      if (!json.liveMonitor) return null;
      setConfig(json.liveMonitor);

      if (typeof window !== 'undefined' && window.pulsedeckDesktop?.notifyLiveConfigChanged) {
        const state = await window.pulsedeckDesktop.notifyLiveConfigChanged(json.liveMonitor);
        setNextPollAtMs(state.nextPollAtMs);
        setIsPaused(state.isPaused);
      }

      await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
      return json.liveMonitor;
    },
    [authenticated, setLoginModalOpen, queryClient]
  );

  const previewPopup = useCallback(async () => {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    const res = await fetch('/api/live/test-popup', { method: 'POST' });
    if (!res.ok) return;
    const data = (await res.json()) as {
      popup?: LivePopupPayload;
      config?: LiveMonitorConfig;
    };
    if (!data.popup) return;
    const activeCfg = data.config ?? configRef.current;
    if (activeCfg.soundEnabled) {
      playPulseChime(data.popup.kind);
    }

    if (
      typeof window !== 'undefined' &&
      window.pulsedeckDesktop?.showDesktopPopup &&
      activeCfg.popupChannel !== 'in_app'
    ) {
      await window.pulsedeckDesktop.showDesktopPopup(data.popup);
      return;
    }
    pushToast(data.popup);
  }, [authenticated, setLoginModalOpen, pushToast]);

  const markAllRead = useCallback(
    async (ids?: string[]) => {
      if (!authenticated) return;
      const res = await fetch('/api/live/events/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ids ? { ids } : {}),
      });
      if (res.ok) {
        const json = (await res.json()) as { unreadCount: number };
        setUnreadCount(json.unreadCount);
        setEvents((prev) =>
          prev.map((ev) =>
            !ids || ids.includes(ev.id) ? { ...ev, isRead: true } : ev
          )
        );
      }
    },
    [authenticated]
  );

  const effectiveNextPollAtMs =
    !config.enabled || isPaused ? null : nextPollAtMs;

  return (
    <LiveMonitorContext.Provider
      value={{
        config,
        summary,
        events,
        unreadCount,
        isPolling,
        isPaused,
        nextPollAtMs: effectiveNextPollAtMs,
        recentDelta,
        toasts,
        triggerNow,
        togglePause,
        updateConfig,
        previewPopup,
        dismissToast,
        markAllRead,
        refreshStatus,
      }}
    >
      {children}
    </LiveMonitorContext.Provider>
  );
}
