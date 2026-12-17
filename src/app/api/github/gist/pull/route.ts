import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/auth';
import { pullConfigFromPrivateGist } from '@/lib/gist-sync';

const PullSchema = z
  .object({
    gistId: z.string().trim().max(120).optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = PullSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid gist pull payload' }, { status: 400 });
  }

  try {
    const result = await pullConfigFromPrivateGist({ gistId: parsed.data?.gistId });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '拉取私有 Gist 失败' },
      { status: 422 }
    );
  }
}
