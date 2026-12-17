import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { runSync } from '@/collectors/sync-orchestrator';
import { isAdminRequest } from '@/lib/auth';

const TriggerSchema = z
  .object({
    projectId: z.string().optional(),
    targetId: z.string().optional(),
    backfill: z.boolean().optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = TriggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const result = await runSync({
    projectId: parsed.data?.projectId,
    targetId: parsed.data?.targetId,
    backfill: parsed.data?.backfill ?? false,
    triggerType: parsed.data?.backfill ? 'backfill' : 'manual',
  });

  return NextResponse.json(result);
}
