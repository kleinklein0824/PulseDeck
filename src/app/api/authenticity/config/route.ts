import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/auth';
import { saveAuthenticityConfig } from '@/lib/authenticity';

const ConfigPatchSchema = z.object({
  scopeKey: z.string().min(1).max(120).default('__all__'),
  preset: z.enum(['conservative', 'balanced', 'relaxed']).optional(),
  perReleaseNpm: z.number().int().min(0).max(500).optional(),
  perReleaseMirror: z.number().int().min(0).max(500).optional(),
  perReleaseGithub: z.number().int().min(0).max(500).optional(),
  addManualLog: z
    .object({
      projectId: z.string().max(120).default(''),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      platform: z.enum(['npm', 'npmmirror', 'github_release', 'all']),
      count: z.number().int().min(1).max(100_000),
      note: z.string().max(120).optional(),
    })
    .optional(),
  deleteManualLogId: z.string().min(1).max(80).optional(),
});

export async function PUT(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = ConfigPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: '配置参数格式不正确', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const config = await saveAuthenticityConfig(parsed.data);
  return NextResponse.json({ ok: true, config });
}
