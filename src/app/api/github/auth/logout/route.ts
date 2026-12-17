import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { clearGitHubOAuthSession } from '@/lib/github-oauth';

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  await clearGitHubOAuthSession();
  return NextResponse.json({ ok: true });
}
