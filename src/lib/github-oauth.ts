import { githubFetchJson } from '@/collectors/github-client';
import { fetchWithRetry } from '@/collectors/http';
import { deleteSetting, getSetting, setSetting } from '@/lib/settings';

export const GITHUB_OAUTH_TOKEN_KEY = 'github_oauth_token';
export const GITHUB_ACCOUNT_PROFILE_KEY = 'github_account_profile';
export const ACCOUNT_HANDLES_KEY = 'account_handles';
export const ACCOUNT_SCAN_DIGEST_KEY = 'account_scan_digest';
export const GIST_SYNC_META_KEY = 'gist_sync_meta';

export interface GitHubAccountProfile {
  id: number;
  login: string;
  name: string | null;
  avatarUrl: string;
  htmlUrl: string;
  scopes: string[];
  connectedAtMs: number;
  authMode: 'oauth_device';
}

export interface AccountDiscoveryHandles {
  npmUsername: string;
  vscodePublisher: string;
  openvsxNamespace: string;
}

export interface AccountScanDigest {
  scannedAtMs: number;
  totalProjects: number;
  totalTargets: number;
  knownTargetKeys: string[];
  newlyDiscoveredCount: number;
  newlyDiscoveredKeys: string[];
}

export interface GistSyncMeta {
  gistId: string | null;
  gistUrl: string | null;
  lastPushedAtMs: number | null;
  lastPulledAtMs: number | null;
  lastSummary?: string | null;
}

export interface DeviceFlowStartResult {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
  scopes: string[];
}

export type DeviceFlowPollResult =
  | { status: 'pending'; interval?: number }
  | { status: 'slow_down'; interval: number }
  | { status: 'expired'; message: string }
  | { status: 'denied'; message: string }
  | { status: 'error'; message: string }
  | {
      status: 'authorized';
      profile: GitHubAccountProfile;
      handles: AccountDiscoveryHandles;
    };

export function buildGitHubOAuthScopes(opts: {
  includePrivateRepos?: boolean;
  includePublicRepoTraffic?: boolean;
  includeGist?: boolean;
}): string[] {
  const scopes = ['read:user'];
  if (opts.includePrivateRepos) {
    scopes.push('repo');
  } else if (opts.includePublicRepoTraffic) {
    scopes.push('public_repo');
  }
  if (opts.includeGist) {
    scopes.push('gist');
  }
  return scopes;
}

export async function getGitHubAccountProfile(): Promise<GitHubAccountProfile | null> {
  const raw = await getSetting(GITHUB_ACCOUNT_PROFILE_KEY).catch(() => null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GitHubAccountProfile>;
    if (!parsed.login || typeof parsed.id !== 'number') return null;
    return {
      id: parsed.id,
      login: parsed.login,
      name: parsed.name ?? null,
      avatarUrl: parsed.avatarUrl ?? '',
      htmlUrl: parsed.htmlUrl ?? `https://github.com/${parsed.login}`,
      scopes: Array.isArray(parsed.scopes) ? parsed.scopes : ['read:user'],
      connectedAtMs: typeof parsed.connectedAtMs === 'number' ? parsed.connectedAtMs : Date.now(),
      authMode: 'oauth_device',
    };
  } catch {
    return null;
  }
}

export async function saveGitHubAccountProfile(
  profile: GitHubAccountProfile
): Promise<void> {
  await setSetting(GITHUB_ACCOUNT_PROFILE_KEY, JSON.stringify(profile));
}

export async function clearGitHubOAuthSession(): Promise<void> {
  await Promise.all([
    deleteSetting(GITHUB_OAUTH_TOKEN_KEY),
    deleteSetting(GITHUB_ACCOUNT_PROFILE_KEY),
  ]);
}

export async function getAccountDiscoveryHandles(): Promise<AccountDiscoveryHandles> {
  const raw = await getSetting(ACCOUNT_HANDLES_KEY).catch(() => null);
  if (!raw) {
    return { npmUsername: '', vscodePublisher: '', openvsxNamespace: '' };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<AccountDiscoveryHandles>;
    return {
      npmUsername: typeof parsed.npmUsername === 'string' ? parsed.npmUsername.trim() : '',
      vscodePublisher:
        typeof parsed.vscodePublisher === 'string' ? parsed.vscodePublisher.trim() : '',
      openvsxNamespace:
        typeof parsed.openvsxNamespace === 'string' ? parsed.openvsxNamespace.trim() : '',
    };
  } catch {
    return { npmUsername: '', vscodePublisher: '', openvsxNamespace: '' };
  }
}

export async function saveAccountDiscoveryHandles(
  patch: Partial<AccountDiscoveryHandles>
): Promise<AccountDiscoveryHandles> {
  const current = await getAccountDiscoveryHandles();
  const next: AccountDiscoveryHandles = {
    npmUsername:
      patch.npmUsername !== undefined ? patch.npmUsername.trim() : current.npmUsername,
    vscodePublisher:
      patch.vscodePublisher !== undefined
        ? patch.vscodePublisher.trim()
        : current.vscodePublisher,
    openvsxNamespace:
      patch.openvsxNamespace !== undefined
        ? patch.openvsxNamespace.trim()
        : current.openvsxNamespace,
  };
  await setSetting(ACCOUNT_HANDLES_KEY, JSON.stringify(next));
  return next;
}

export async function getAccountScanDigest(): Promise<AccountScanDigest | null> {
  const raw = await getSetting(ACCOUNT_SCAN_DIGEST_KEY).catch(() => null);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AccountScanDigest>;
    if (typeof parsed.scannedAtMs !== 'number') return null;
    return {
      scannedAtMs: parsed.scannedAtMs,
      totalProjects: typeof parsed.totalProjects === 'number' ? parsed.totalProjects : 0,
      totalTargets: typeof parsed.totalTargets === 'number' ? parsed.totalTargets : 0,
      knownTargetKeys: Array.isArray(parsed.knownTargetKeys) ? parsed.knownTargetKeys : [],
      newlyDiscoveredCount:
        typeof parsed.newlyDiscoveredCount === 'number' ? parsed.newlyDiscoveredCount : 0,
      newlyDiscoveredKeys: Array.isArray(parsed.newlyDiscoveredKeys)
        ? parsed.newlyDiscoveredKeys
        : [],
    };
  } catch {
    return null;
  }
}

export async function saveAccountScanDigest(digest: AccountScanDigest): Promise<void> {
  await setSetting(ACCOUNT_SCAN_DIGEST_KEY, JSON.stringify(digest));
}

export async function getGistSyncMeta(): Promise<GistSyncMeta> {
  const raw = await getSetting(GIST_SYNC_META_KEY).catch(() => null);
  if (!raw) {
    return {
      gistId: null,
      gistUrl: null,
      lastPushedAtMs: null,
      lastPulledAtMs: null,
      lastSummary: null,
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<GistSyncMeta>;
    return {
      gistId: typeof parsed.gistId === 'string' && parsed.gistId ? parsed.gistId : null,
      gistUrl: typeof parsed.gistUrl === 'string' && parsed.gistUrl ? parsed.gistUrl : null,
      lastPushedAtMs:
        typeof parsed.lastPushedAtMs === 'number' ? parsed.lastPushedAtMs : null,
      lastPulledAtMs:
        typeof parsed.lastPulledAtMs === 'number' ? parsed.lastPulledAtMs : null,
      lastSummary: typeof parsed.lastSummary === 'string' ? parsed.lastSummary : null,
    };
  } catch {
    return {
      gistId: null,
      gistUrl: null,
      lastPushedAtMs: null,
      lastPulledAtMs: null,
      lastSummary: null,
    };
  }
}

export async function saveGistSyncMeta(meta: GistSyncMeta): Promise<void> {
  await setSetting(GIST_SYNC_META_KEY, JSON.stringify(meta));
}

interface DeviceCodeApiResponse {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
  error_description?: string;
}

export async function startGitHubDeviceFlow(opts: {
  clientId: string;
  includePrivateRepos?: boolean;
  includePublicRepoTraffic?: boolean;
  includeGist?: boolean;
}): Promise<DeviceFlowStartResult> {
  const clientId = opts.clientId.trim();
  if (!clientId) {
    throw new Error('GitHub OAuth Client ID 不能为空');
  }

  const scopes = buildGitHubOAuthScopes({
    includePrivateRepos: opts.includePrivateRepos,
    includePublicRepoTraffic: opts.includePublicRepoTraffic,
    includeGist: opts.includeGist,
  });

  const body = new URLSearchParams({
    client_id: clientId,
    scope: scopes.join(' '),
  });

  const res = await fetchWithRetry('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    timeoutMs: 15_000,
    maxRetries: 1,
  });

  const data = (await res.json()) as DeviceCodeApiResponse;
  if (data.error || !data.device_code || !data.user_code || !data.verification_uri) {
    const desc = data.error_description || data.error || 'GitHub Device Flow 初始化失败';
    if (desc.toLowerCase().includes('device flow')) {
      throw new Error(
        `${desc}（请在 GitHub OAuth App 设置页面勾选 "Enable Device Flow" 后重试）`
      );
    }
    throw new Error(desc);
  }

  return {
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri,
    expiresIn: Number(data.expires_in) || 900,
    interval: Math.max(5, Number(data.interval) || 5),
    scopes,
  };
}

interface DeviceTokenApiResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
  interval?: number;
}

interface GitHubUserApi {
  id: number;
  login: string;
  name?: string | null;
  avatar_url?: string;
  html_url?: string;
}

function parseScopesList(headerValue: string | null, fallbackScope?: string): string[] {
  const raw = headerValue || fallbackScope || '';
  const items = raw
    .split(/[,\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (items.length === 0) return ['read:user'];
  return Array.from(new Set(items));
}

export async function pollGitHubDeviceToken(opts: {
  clientId: string;
  deviceCode: string;
}): Promise<DeviceFlowPollResult> {
  const clientId = opts.clientId.trim();
  const deviceCode = opts.deviceCode.trim();
  if (!clientId || !deviceCode) {
    return { status: 'error', message: '缺少 Client ID 或 Device Code' };
  }

  const body = new URLSearchParams({
    client_id: clientId,
    device_code: deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  });

  const res = await fetchWithRetry('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
    timeoutMs: 15_000,
    maxRetries: 0,
  });

  const data = (await res.json()) as DeviceTokenApiResponse;

  if (data.error) {
    switch (data.error) {
      case 'authorization_pending':
        return { status: 'pending' };
      case 'slow_down':
        return {
          status: 'slow_down',
          interval: Math.max(10, Number(data.interval) || 10),
        };
      case 'expired_token':
        return {
          status: 'expired',
          message: '授权码已过期，请重新生成授权码并完成验证。',
        };
      case 'access_denied':
        return {
          status: 'denied',
          message: '你已取消 GitHub 授权请求。',
        };
      default:
        return {
          status: 'error',
          message: data.error_description || data.error,
        };
    }
  }

  if (!data.access_token) {
    return { status: 'error', message: 'GitHub 未返回 access_token' };
  }

  const { data: user, headers } = await githubFetchJson<GitHubUserApi>(
    'https://api.github.com/user',
    { githubToken: data.access_token }
  );

  const scopes = parseScopesList(headers.get('x-oauth-scopes'), data.scope);
  const profile: GitHubAccountProfile = {
    id: user.id,
    login: user.login,
    name: user.name ?? null,
    avatarUrl: user.avatar_url ?? '',
    htmlUrl: user.html_url ?? `https://github.com/${user.login}`,
    scopes,
    connectedAtMs: Date.now(),
    authMode: 'oauth_device',
  };

  await setSetting(GITHUB_OAUTH_TOKEN_KEY, data.access_token);
  await saveGitHubAccountProfile(profile);

  const existingHandles = await getAccountDiscoveryHandles();
  const handles = existingHandles.npmUsername
    ? existingHandles
    : await saveAccountDiscoveryHandles({ npmUsername: profile.login });

  return {
    status: 'authorized',
    profile,
    handles,
  };
}
