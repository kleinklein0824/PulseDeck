import type { CurrentLiveSummary, LiveMonitorConfig, LivePopupPayload, LiveSyncSnapshot } from '@/lib/live-monitor-types';

export interface DesktopLiveMonitorState {
  isPolling: boolean;
  isPaused: boolean;
  nextPollAtMs: number | null;
  lastPollAtMs: number | null;
  config: LiveMonitorConfig;
  summary: CurrentLiveSummary | null;
}

export interface DesktopLiveSyncEvent {
  reason: 'startup' | 'poll' | 'manual';
  skipped: boolean;
  sync: {
    runId: string;
    totalTargets: number;
    succeeded: number;
    failed: number;
    alertsTriggered: number;
  } | null;
  snapshot: LiveSyncSnapshot | null;
  shouldNotify: boolean;
  popup: LivePopupPayload | null;
  config: LiveMonitorConfig;
  summary: CurrentLiveSummary | null;
  nextPollAtMs: number | null;
  isPaused: boolean;
  error: string | null;
}

export interface PulseDeckDesktopBridge {
  isDesktop: boolean;
  version: string;
  openDataDir: () => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  toggleAlwaysOnTop: () => Promise<boolean>;
  toggleMiniMode: () => Promise<boolean>;
  getWindowState: () => Promise<{ alwaysOnTop: boolean; miniMode: boolean }>;
  sendNotification: (title: string, body: string) => Promise<boolean>;
  getLiveMonitorState: () => Promise<DesktopLiveMonitorState>;
  triggerLivePoll: (opts?: {
    reason?: 'startup' | 'poll' | 'manual';
    forceAll?: boolean;
    forcePopup?: boolean;
    projectId?: string;
  }) => Promise<DesktopLiveSyncEvent | null>;
  toggleLivePause: (paused?: boolean) => Promise<DesktopLiveMonitorState>;
  notifyLiveConfigChanged: (cfg?: Partial<LiveMonitorConfig>) => Promise<DesktopLiveMonitorState>;
  showDesktopPopup: (payload: LivePopupPayload) => Promise<boolean>;
  onLiveSyncResult: (cb: (event: DesktopLiveSyncEvent) => void) => () => void;
  onNavigateRoute: (cb: (route: string) => void) => () => void;
}

declare global {
  interface Window {
    pulsedeckDesktop?: PulseDeckDesktopBridge;
  }
}

export {};
