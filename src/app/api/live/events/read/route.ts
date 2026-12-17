import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest, isCronRequest } from '@/lib/auth';
import { markLiveEventsRead } from '@/lib/live-monitor';

const ReadSchema = z
  .object({
    ids: z.array(z.string()).optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req) && !isCronRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = ReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const unreadCount = await markLiveEventsRead(parsed.data?.ids);
  return NextResponse.json({ ok: true, unreadCount });
}
