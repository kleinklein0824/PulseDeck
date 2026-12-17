import fs from 'node:fs';
import { count, eq } from 'drizzle-orm';
import { db, ensureSchema, getResolvedDataDir, getResolvedDbPath } from '@/db';
import {
  appSettings,
  dailyMetrics,
  projects,
  releaseEvents,
  starSnapshots,
  targets,
} from '@/db/schema';

import {
  DEFAULT_LIVE_MONITOR_CONFIG,
  normalizeLiveMonitorConfig,
  type LiveMonitorConfig,
  type PopupChannel,
} from '@/lib/live-monitor-types';

export {
  DEFAULT_LIVE_MONITOR_CONFIG,
  normalizeLiveMonitorConfig,
  type LiveMonitorConfig,
  type PopupChannel,
};

export type ProxyMode = 'auto' | 'direct' | 'manual';

export interface NetworkConfig {
  proxyMode: ProxyMode;
  manualProxyUrl: string;
  effectiveProxyUrl: string | null;
  detectedSystemProxy: string | null;
  githubApiBase: string;
}

const DEFAULT_GITHUB_API_BASE = 'https://api.github.com';
const NETWORK_CACHE_TTL_MS = 5_000;

let cachedNetworkConfig: { value: NetworkConfig; expiresAt: number } | null = null;

export function invalidateNetworkConfigCache() {
  cachedNetworkConfig = null;
}

export function normalizeProxyMode(raw?: string | null): ProxyMode {
  if (raw === 'direct' || raw === 'manual' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function normalizeHttpUrl(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
  } catch {
    return null;
  }
}

export function resolveEffectiveProxyUrl(
  mode: ProxyMode,
  manualUrl?: string | null,
  systemProxy?: string | null,
  envProxy?: string | null
): string | null {
  if (mode === 'direct') {
    return null;
  }
  const cleanManual = normalizeHttpUrl(manualUrl);
  if (mode === 'manual') {
    return cleanManual;
  }
  return cleanManual ?? normalizeHttpUrl(systemProxy) ?? normalizeHttpUrl(envProxy) ?? null;
}

export function rewriteGithubApiUrl(rawUrl: string, customBase?: string | null): string {
  const cleanBase = normalizeHttpUrl(customBase);
  if (!cleanBase || cleanBase === DEFAULT_GITHUB_API_BASE) {
    return rawUrl;
  }
  if (rawUrl.startsWith(DEFAULT_GITHUB_API_BASE)) {
    return `${cleanBase}${rawUrl.slice(DEFAULT_GITHUB_API_BASE.length)}`;
  }
  return rawUrl;
}

export async function getSetting(key: string): Promise<string | null> {
  await ensureSchema();
  const [row] = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, key))
    .limit(1);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string): Promise<void> {
  await ensureSchema();
  await db
    .insert(appSettings)
    .values({ key, value, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { value, updatedAt: new Date() },
    });
  invalidateNetworkConfigCache();
}

export async function deleteSetting(key: string): Promise<void> {
  await ensureSchema();
  await db.delete(appSettings).where(eq(appSettings.key, key));
  invalidateNetworkConfigCache();
}

export async function getNetworkConfig(): Promise<NetworkConfig> {
  const detectedSystemProxy = normalizeHttpUrl(process.env.PULSEDECK_SYSTEM_PROXY);
  const envProxy = normalizeHttpUrl(
    process.env.HTTPS_PROXY ||
      process.env.https_proxy ||
      process.env.HTTP_PROXY ||
      process.env.http_proxy
  );

  if (process.env.VITEST === 'true') {
    const mode = normalizeProxyMode(process.env.PULSEDECK_PROXY_MODE);
    return {
      proxyMode: mode,
      manualProxyUrl: '',
      effectiveProxyUrl: resolveEffectiveProxyUrl(mode, null, detectedSystemProxy, envProxy),
      detectedSystemProxy,
      githubApiBase: normalizeHttpUrl(process.env.GITHUB_API_BASE) ?? DEFAULT_GITHUB_API_BASE,
    };
  }

  if (cachedNetworkConfig && Date.now() < cachedNetworkConfig.expiresAt) {
    return cachedNetworkConfig.value;
  }

  const [rawMode, rawManualProxy, rawGhBase] = await Promise.all([
    getSetting('proxy_mode').catch(() => null),
    getSetting('http_proxy').catch(() => null),
    getSetting('github_api_base').catch(() => null),
  ]);

  const proxyMode = normalizeProxyMode(rawMode);
  const manualProxyUrl = normalizeHttpUrl(rawManualProxy) ?? '';
  const effectiveProxyUrl = resolveEffectiveProxyUrl(
    proxyMode,
    manualProxyUrl,
    detectedSystemProxy,
    envProxy
  );
  const githubApiBase =
    normalizeHttpUrl(rawGhBase) ??
    normalizeHttpUrl(process.env.GITHUB_API_BASE) ??
    DEFAULT_GITHUB_API_BASE;

  const config: NetworkConfig = {
    proxyMode,
    manualProxyUrl,
    effectiveProxyUrl,
    detectedSystemProxy,
    githubApiBase,
  };
  cachedNetworkConfig = {
    value: config,
    expiresAt: Date.now() + NETWORK_CACHE_TTL_MS,
  };
  return config;
}

export type GithubTokenSource = 'pat' | 'oauth_device' | 'env' | 'none';

export async function getEffectiveGithubTokenInfo(): Promise<{
  token?: string;
  source: GithubTokenSource;
}> {
  const dbToken = await getSetting('github_token').catch(() => null);
  const trimmedPat = dbToken?.trim();
  if (trimmedPat) {
    return { token: trimmedPat, source: 'pat' };
  }
  const oauthToken = await getSetting('github_oauth_token').catch(() => null);
  const trimmedOauth = oauthToken?.trim();
  if (trimmedOauth) {
    return { token: trimmedOauth, source: 'oauth_device' };
  }
  const envToken = process.env.GITHUB_TOKEN?.trim();
  if (envToken) {
    return { token: envToken, source: 'env' };
  }
  return { token: undefined, source: 'none' };
}

export async function getEffectiveGithubToken(): Promise<string | undefined> {
  const info = await getEffectiveGithubTokenInfo();
  return info.token;
}

export async function getEffectiveGithubOAuthClientId(): Promise<{
  clientId: string;
  source: 'settings' | 'env' | 'none';
}> {
  const dbClientId = await getSetting('github_oauth_client_id').catch(() => null);
  const trimmedDb = dbClientId?.trim();
  if (trimmedDb) {
    return { clientId: trimmedDb, source: 'settings' };
  }
  const envClientId = process.env.GITHUB_OAUTH_CLIENT_ID?.trim();
  if (envClientId) {
    return { clientId: envClientId, source: 'env' };
  }
  return { clientId: '', source: 'none' };
}

export function maskSecretToken(token?: string | null): string | null {
  if (!token) return null;
  const t = token.trim();
  if (t.length <= 8) return '****';
  return `${t.slice(0, 4)}****${t.slice(-4)}`;
}

export async function getAutoSyncHours(): Promise<number> {
  const raw = await getSetting('auto_sync_hours').catch(() => null);
  const parsed = raw ? Number(raw) : 6;
  if (!Number.isFinite(parsed) || parsed < 1) return 6;
  return Math.min(24, Math.round(parsed));
}

const LIVE_MONITOR_SETTINGS_KEY = 'live_monitor_config';

export async function getLiveMonitorConfig(): Promise<LiveMonitorConfig> {
  const raw = await getSetting(LIVE_MONITOR_SETTINGS_KEY).catch(() => null);
  if (!raw) return { ...DEFAULT_LIVE_MONITOR_CONFIG };
  try {
    const parsed = JSON.parse(raw) as Partial<LiveMonitorConfig>;
    return normalizeLiveMonitorConfig(parsed);
  } catch {
    return { ...DEFAULT_LIVE_MONITOR_CONFIG };
  }
}

export async function saveLiveMonitorConfig(
  patch: Partial<LiveMonitorConfig>
): Promise<LiveMonitorConfig> {
  const current = await getLiveMonitorConfig();
  const next = normalizeLiveMonitorConfig({ ...current, ...patch });
  await setSetting(LIVE_MONITOR_SETTINGS_KEY, JSON.stringify(next));
  return next;
}

export async function getSystemStats() {
  await ensureSchema();
  const dbPath = getResolvedDbPath();
  const dataDir = getResolvedDataDir();
  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(dbPath).size;
  } catch {
    dbSizeBytes = 0;
  }

  const [
    [projCnt],
    [targetCnt],
    [metricCnt],
    [relCnt],
    [starCnt],
  ] = await Promise.all([
    db.select({ v: count() }).from(projects),
    db.select({ v: count() }).from(targets),
    db.select({ v: count() }).from(dailyMetrics),
    db.select({ v: count() }).from(releaseEvents),
    db.select({ v: count() }).from(starSnapshots),
  ]);

  return {
    dataDir,
    dbPath,
    dbSizeBytes,
    counts: {
      projects: projCnt?.v ?? 0,
      targets: targetCnt?.v ?? 0,
      dailyMetrics: metricCnt?.v ?? 0,
      releaseEvents: relCnt?.v ?? 0,
      starSnapshots: starCnt?.v ?? 0,
    },
  };
}
