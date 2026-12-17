import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getGitHubRateLimitSnapshot } from '@/collectors/github-client';
import { isAdminRequest } from '@/lib/auth';
import {
  getAccountDiscoveryHandles,
  getAccountScanDigest,
  getGistSyncMeta,
  getGitHubAccountProfile,
  saveAccountDiscoveryHandles,
} from '@/lib/github-oauth';
import {
  deleteSetting,
  getAutoSyncHours,
  getEffectiveGithubOAuthClientId,
  getEffectiveGithubTokenInfo,
  getLiveMonitorConfig,
  getNetworkConfig,
  getSetting,
  getSystemStats,
  maskSecretToken,
  normalizeHttpUrl,
  saveLiveMonitorConfig,
  setSetting,
} from '@/lib/settings';

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const [
    tokenInfo,
    oauthClientIdInfo,
    githubAccount,
    accountHandles,
    gistSync,
    accountScanDigest,
    autoSyncHours,
    systemStats,
    network,
    liveMonitor,
    themePalette,
  ] = await Promise.all([
    getEffectiveGithubTokenInfo(),
    getEffectiveGithubOAuthClientId(),
    getGitHubAccountProfile(),
    getAccountDiscoveryHandles(),
    getGistSyncMeta(),
    getAccountScanDigest(),
    getAutoSyncHours(),
    getSystemStats(),
    getNetworkConfig(),
    getLiveMonitorConfig(),
    getSetting('theme_palette').catch(() => null),
  ]);

  return NextResponse.json({
    hasGithubToken: Boolean(tokenInfo.token),
    githubTokenMasked: maskSecretToken(tokenInfo.token),
    githubTokenSource: tokenInfo.source,
    githubAccount,
    githubOAuthClientId: oauthClientIdInfo.clientId,
    githubOAuthClientIdSource: oauthClientIdInfo.source,
    accountHandles,
    gistSync,
    accountScanDigest,
    autoSyncHours,
    githubRateLimit: getGitHubRateLimitSnapshot(),
    systemStats,
    network,
    liveMonitor,
    themePalette,
  });
}

const LiveMonitorPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    pollIntervalMinutes: z.number().int().min(1).max(60).optional(),
    startupAutoSync: z.boolean().optional(),
    startupPopup: z.boolean().optional(),
    notifyOnDownloadRise: z.boolean().optional(),
    minDownloadDelta: z.number().int().min(1).max(1_000_000).optional(),
    notifyOnStarRise: z.boolean().optional(),
    notifyOnMilestone: z.boolean().optional(),
    notifyOnNewVersion: z.boolean().optional(),
    popupChannel: z.enum(['both', 'desktop_card', 'in_app', 'system_toast']).optional(),
    popupDurationSec: z.number().int().min(4).max(30).optional(),
    soundEnabled: z.boolean().optional(),
    quietHoursEnabled: z.boolean().optional(),
    quietHoursStart: z.number().int().min(0).max(23).optional(),
    quietHoursEnd: z.number().int().min(0).max(23).optional(),
  })
  .optional();

const UpdateSettingsSchema = z.object({
  githubToken: z.string().nullable().optional(),
  githubOAuthClientId: z.string().max(120).nullable().optional(),
  accountHandles: z
    .object({
      npmUsername: z.string().trim().max(100).optional(),
      vscodePublisher: z.string().trim().max(100).optional(),
      openvsxNamespace: z.string().trim().max(100).optional(),
    })
    .optional(),
  autoSyncHours: z.number().int().min(1).max(24).optional(),
  proxyMode: z.enum(['auto', 'direct', 'manual']).optional(),
  manualProxyUrl: z.string().nullable().optional(),
  githubApiBase: z.string().nullable().optional(),
  liveMonitor: LiveMonitorPatchSchema,
  themePalette: z.string().max(2000).nullable().optional(),
});

export async function PATCH(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = UpdateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid settings payload' }, { status: 400 });
  }

  if (parsed.data.githubToken !== undefined) {
    const t = parsed.data.githubToken?.trim();
    if (!t) {
      await deleteSetting('github_token');
    } else {
      await setSetting('github_token', t);
    }
  }

  if (parsed.data.githubOAuthClientId !== undefined) {
    const cid = parsed.data.githubOAuthClientId?.trim();
    if (!cid) {
      await deleteSetting('github_oauth_client_id');
    } else {
      await setSetting('github_oauth_client_id', cid);
    }
  }

  if (parsed.data.accountHandles !== undefined) {
    await saveAccountDiscoveryHandles(parsed.data.accountHandles);
  }

  if (parsed.data.autoSyncHours !== undefined) {
    await setSetting('auto_sync_hours', String(parsed.data.autoSyncHours));
  }

  if (parsed.data.proxyMode !== undefined) {
    await setSetting('proxy_mode', parsed.data.proxyMode);
  }

  if (parsed.data.manualProxyUrl !== undefined) {
    const raw = parsed.data.manualProxyUrl?.trim();
    if (!raw) {
      await deleteSetting('http_proxy');
    } else {
      const normalized = normalizeHttpUrl(raw);
      if (!normalized) {
        return NextResponse.json(
          { error: '代理地址格式无效，请使用 http:// 或 https:// 开头（例如 http://127.0.0.1:7890）' },
          { status: 400 }
        );
      }
      await setSetting('http_proxy', normalized);
    }
  }

  if (parsed.data.githubApiBase !== undefined) {
    const raw = parsed.data.githubApiBase?.trim();
    if (!raw) {
      await deleteSetting('github_api_base');
    } else {
      const normalized = normalizeHttpUrl(raw);
      if (!normalized) {
        return NextResponse.json(
          { error: 'GitHub API 地址格式无效，请使用 https:// 或 http:// 开头' },
          { status: 400 }
        );
      }
      await setSetting('github_api_base', normalized);
    }
  }

  let updatedLiveMonitor;
  if (parsed.data.liveMonitor !== undefined) {
    updatedLiveMonitor = await saveLiveMonitorConfig(parsed.data.liveMonitor);
  }

  if (parsed.data.themePalette !== undefined) {
    const rawPalette = parsed.data.themePalette?.trim();
    if (!rawPalette) {
      await deleteSetting('theme_palette');
    } else {
      await setSetting('theme_palette', rawPalette);
    }
  }

  const [tokenInfo, oauthClientIdInfo, accountHandles, autoSyncHours, network, liveMonitor] =
    await Promise.all([
      getEffectiveGithubTokenInfo(),
      getEffectiveGithubOAuthClientId(),
      getAccountDiscoveryHandles(),
      getAutoSyncHours(),
      getNetworkConfig(),
      updatedLiveMonitor ? Promise.resolve(updatedLiveMonitor) : getLiveMonitorConfig(),
    ]);
  return NextResponse.json({
    saved: true,
    hasGithubToken: Boolean(tokenInfo.token),
    githubTokenMasked: maskSecretToken(tokenInfo.token),
    githubTokenSource: tokenInfo.source,
    githubOAuthClientId: oauthClientIdInfo.clientId,
    githubOAuthClientIdSource: oauthClientIdInfo.source,
    accountHandles,
    autoSyncHours,
    network,
    liveMonitor,
  });
}
