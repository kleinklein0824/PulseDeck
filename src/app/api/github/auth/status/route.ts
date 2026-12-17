import { NextRequest, NextResponse } from 'next/server';
import { getGitHubRateLimitSnapshot } from '@/collectors/github-client';
import { isAdminRequest } from '@/lib/auth';
import {
  GITHUB_OAUTH_TOKEN_KEY,
  getAccountDiscoveryHandles,
  getAccountScanDigest,
  getGistSyncMeta,
  getGitHubAccountProfile,
} from '@/lib/github-oauth';
import {
  getEffectiveGithubOAuthClientId,
  getEffectiveGithubTokenInfo,
  getSetting,
  maskSecretToken,
} from '@/lib/settings';

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({
      requiresAdmin: true,
      connected: false,
    });
  }

  const [
    profile,
    oauthToken,
    handles,
    clientIdInfo,
    tokenInfo,
    gistSync,
    scanDigest,
  ] = await Promise.all([
    getGitHubAccountProfile(),
    getSetting(GITHUB_OAUTH_TOKEN_KEY).catch(() => null),
    getAccountDiscoveryHandles(),
    getEffectiveGithubOAuthClientId(),
    getEffectiveGithubTokenInfo(),
    getGistSyncMeta(),
    getAccountScanDigest(),
  ]);

  const connected = Boolean(profile && oauthToken?.trim());

  return NextResponse.json({
    requiresAdmin: false,
    connected,
    profile: connected ? profile : null,
    handles,
    clientIdConfigured: Boolean(clientIdInfo.clientId),
    clientIdMasked: maskSecretToken(clientIdInfo.clientId),
    clientId: clientIdInfo.clientId,
    clientIdSource: clientIdInfo.source,
    tokenSource: tokenInfo.source,
    hasGithubToken: Boolean(tokenInfo.token),
    rateLimit: getGitHubRateLimitSnapshot(),
    gistSync,
    scanDigest,
  });
}
