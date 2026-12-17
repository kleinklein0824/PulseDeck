import { NextResponse } from 'next/server';
import { ensureSchema } from '@/db';
import { isDesktopMode } from '@/lib/auth';
import { computeCurrentLiveSummary } from '@/lib/live-monitor';
import { getAutoSyncHours, getLiveMonitorConfig } from '@/lib/settings';

export async function GET() {
  await ensureSchema();
  const [autoSyncHours, liveMonitor] = await Promise.all([
    getAutoSyncHours(),
    getLiveMonitorConfig(),
  ]);

  let summary: {
    totalCumulative: number;
    todayDownloads: number;
    latestDayDownloads: number;
    totalStars: number;
  } | null = null;

  try {
    const live = await computeCurrentLiveSummary();
    summary = {
      totalCumulative: live.totalCumulative,
      todayDownloads: live.todayDownloads,
      latestDayDownloads: live.latestCompletedDayDownloads,
      totalStars: live.totalStars,
    };
  } catch {
    summary = null;
  }

  return NextResponse.json({
    ok: true,
    desktopMode: isDesktopMode(),
    autoSyncHours,
    liveMonitor,
    summary,
    timestamp: Date.now(),
  });
}
