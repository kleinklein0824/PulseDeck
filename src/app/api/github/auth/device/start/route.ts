import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isAdminRequest } from '@/lib/auth';
import { startGitHubDeviceFlow } from '@/lib/github-oauth';
import { getEffectiveGithubOAuthClientId, setSetting } from '@/lib/settings';

const StartSchema = z.object({
  includePrivateRepos: z.boolean().optional().default(false),
  includePublicRepoTraffic: z.boolean().optional().default(false),
  includeGist: z.boolean().optional().default(false),
  clientId: z.string().trim().max(120).optional(),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = StartSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid request payload' }, { status: 400 });
  }

  let effectiveClientId = parsed.data.clientId?.trim() || '';
  if (effectiveClientId) {
    await setSetting('github_oauth_client_id', effectiveClientId);
  } else {
    const info = await getEffectiveGithubOAuthClientId();
    effectiveClientId = info.clientId;
  }

  if (!effectiveClientId) {
    return NextResponse.json(
      {
        error:
          '请先配置 GitHub OAuth Client ID（前往 https://github.com/settings/applications/new 创建 OAuth App 并勾选 Enable Device Flow）',
        missingClientId: true,
      },
      { status: 400 }
    );
  }

  try {
    const result = await startGitHubDeviceFlow({
      clientId: effectiveClientId,
      includePrivateRepos: parsed.data.includePrivateRepos,
      includePublicRepoTraffic: parsed.data.includePublicRepoTraffic,
      includeGist: parsed.data.includeGist,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'GitHub Device Flow 启动失败',
      },
      { status: 502 }
    );
  }
}
