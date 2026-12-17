import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { githubFetchJson } from '@/collectors/github-client';
import { isAdminRequest } from '@/lib/auth';
import { getEffectiveGithubToken } from '@/lib/settings';

const TestSchema = z.object({
  token: z.string().optional(),
});

interface RateLimitResponse {
  resources: {
    core: {
      limit: number;
      remaining: number;
      used: number;
      reset: number;
    };
  };
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = TestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const token = parsed.data.token?.trim() || (await getEffectiveGithubToken());
  try {
    const { data } = await githubFetchJson<RateLimitResponse>(
      'https://api.github.com/rate_limit',
      { githubToken: token }
    );
    const core = data.resources.core;
    return NextResponse.json({
      ok: true,
      authenticated: Boolean(token),
      limit: core.limit,
      remaining: core.remaining,
      used: core.used,
      resetAtMs: core.reset * 1000,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'GitHub API test failed',
      },
      { status: 422 }
    );
  }
}
