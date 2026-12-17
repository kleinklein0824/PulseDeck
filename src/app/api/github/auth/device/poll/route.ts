import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/auth';
import { pollGitHubDeviceToken } from '@/lib/github-oauth';
import { getEffectiveGithubOAuthClientId } from '@/lib/settings';

const PollSchema = z.object({
  deviceCode: z.string().trim().min(1),
  clientId: z.string().trim().max(120).optional(),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = PollSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid poll payload' }, { status: 400 });
  }

  const info = await getEffectiveGithubOAuthClientId();
  const effectiveClientId = parsed.data.clientId?.trim() || info.clientId;
  if (!effectiveClientId) {
    return NextResponse.json({ error: 'GitHub OAuth Client ID 未配置' }, { status: 400 });
  }

  try {
    const result = await pollGitHubDeviceToken({
      clientId: effectiveClientId,
      deviceCode: parsed.data.deviceCode,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        status: 'error',
        message: err instanceof Error ? err.message : 'GitHub 授权状态查询失败',
      },
      { status: 502 }
    );
  }
}
