import { NextRequest, NextResponse } from 'next/server';
import { runSync } from '@/collectors/sync-orchestrator';
import { isCronRequest } from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!isCronRequest(req)) {
    return NextResponse.json({ error: 'Unauthorized cron call.' }, { status: 401 });
  }

  const result = await runSync({
    backfill: false,
    triggerType: 'cron',
  });

  return NextResponse.json(result);
}

export async function GET(req: NextRequest) {
  return POST(req);
}
