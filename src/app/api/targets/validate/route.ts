import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAdapter } from '@/collectors/registry';
import { isAdminRequest } from '@/lib/auth';

const ValidateSchema = z.object({
  platform: z.enum(['npm', 'npmmirror', 'github_release', 'dsh_market', 'vscode', 'openvsx']),
  identifier: z.string().trim().min(1).max(200),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = ValidateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid input' }, { status: 400 });
  }

  try {
    const adapter = getAdapter(parsed.data.platform);
    const meta = await adapter.validateAndFetchMeta(parsed.data.identifier, {
      githubToken: process.env.GITHUB_TOKEN,
    });
    return NextResponse.json({
      valid: true,
      countsTowardTotal: adapter.defaultCountsTowardTotal,
      metadata: meta,
    });
  } catch (err) {
    return NextResponse.json(
      {
        valid: false,
        error: err instanceof Error ? err.message : 'Validation failed',
      },
      { status: 422 }
    );
  }
}
