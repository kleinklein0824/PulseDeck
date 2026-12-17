import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest, isCronRequest } from '@/lib/auth';
import { buildSampleTestPopup, computeCurrentLiveSummary } from '@/lib/live-monitor';
import { getLiveMonitorConfig } from '@/lib/settings';

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req) && !isCronRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const [summary, config] = await Promise.all([
    computeCurrentLiveSummary(),
    getLiveMonitorConfig(),
  ]);

  const popup = buildSampleTestPopup(summary, config);
  return NextResponse.json({ popup, config });
}
