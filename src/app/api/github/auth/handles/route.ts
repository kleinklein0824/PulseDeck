import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/auth';
import { saveAccountDiscoveryHandles } from '@/lib/github-oauth';

const HandlesSchema = z.object({
  npmUsername: z.string().trim().max(100).optional(),
  vscodePublisher: z.string().trim().max(100).optional(),
  openvsxNamespace: z.string().trim().max(100).optional(),
});

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = HandlesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid handles payload' }, { status: 400 });
  }

  const handles = await saveAccountDiscoveryHandles(parsed.data);
  return NextResponse.json({ handles });
}
