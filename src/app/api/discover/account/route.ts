import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { scanConnectedAccount } from '@/collectors/account-scanner';
import { isAdminRequest } from '@/lib/auth';
import { getAccountDiscoveryHandles, saveAccountDiscoveryHandles } from '@/lib/github-oauth';
import { getEffectiveGithubToken } from '@/lib/settings';

const AccountScanSchema = z
  .object({
    includePrivateRepos: z.boolean().optional().default(false),
    includeOrgs: z.boolean().optional().default(true),
    includeArchived: z.boolean().optional().default(false),
    npmUsername: z.string().trim().max(100).optional(),
    vscodePublisher: z.string().trim().max(100).optional(),
    openvsxNamespace: z.string().trim().max(100).optional(),
  })
  .optional();

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = AccountScanSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid scan request payload' }, { status: 400 });
  }

  const input = parsed.data ?? {
    includePrivateRepos: false,
    includeOrgs: true,
    includeArchived: false,
  };

  if (
    input.npmUsername !== undefined ||
    input.vscodePublisher !== undefined ||
    input.openvsxNamespace !== undefined
  ) {
    await saveAccountDiscoveryHandles({
      npmUsername: input.npmUsername,
      vscodePublisher: input.vscodePublisher,
      openvsxNamespace: input.openvsxNamespace,
    });
  }

  const [token, handles] = await Promise.all([
    getEffectiveGithubToken(),
    getAccountDiscoveryHandles(),
  ]);

  const hasAnyHandle = Boolean(
    handles.npmUsername || handles.vscodePublisher || handles.openvsxNamespace
  );

  if (!token && !hasAnyHandle) {
    return NextResponse.json(
      {
        error: '请先连接 GitHub 账号，或填写至少一个公开作者名（npm 用户名 / VS Code Publisher）再开始扫描。',
      },
      { status: 400 }
    );
  }

  try {
    const result = await scanConnectedAccount({
      includePrivateRepos: input.includePrivateRepos,
      includeOrgs: input.includeOrgs,
      includeArchived: input.includeArchived,
      npmUsername: handles.npmUsername,
      vscodePublisher: handles.vscodePublisher,
      openvsxNamespace: handles.openvsxNamespace,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : '账号资产扫描失败',
      },
      { status: 500 }
    );
  }
}
