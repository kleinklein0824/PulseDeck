import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/auth';
import { syncTrafficForScope } from '@/collectors/github-traffic';

const SyncTrafficSchema = z.object({
  projectId: z.string().max(120).optional(),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = SyncTrafficSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
  }

  const result = await syncTrafficForScope(parsed.data.projectId || undefined);
  return NextResponse.json(result);
}
