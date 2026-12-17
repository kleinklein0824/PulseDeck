import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { fetchWithRetry, HttpError } from '@/collectors/http';
import { isAdminRequest } from '@/lib/auth';
import {
  getEffectiveGithubToken,
  getNetworkConfig,
  normalizeHttpUrl,
  resolveEffectiveProxyUrl,
  rewriteGithubApiUrl,
} from '@/lib/settings';

const ProbeBodySchema = z.object({
  proxyMode: z.enum(['auto', 'direct', 'manual']).optional(),
  manualProxyUrl: z.string().nullable().optional(),
  githubApiBase: z.string().nullable().optional(),
});

interface ProbeTarget {
  key: 'npmmirror' | 'npm' | 'vscode' | 'openvsx' | 'dsh_market' | 'github';
  label: string;
  host: string;
  url: string;
  method: 'GET' | 'HEAD' | 'POST';
  headers?: Record<string, string>;
  body?: string;
  chinaDirectNote: string;
}

export interface NetworkProbeResult {
  key: ProbeTarget['key'];
  label: string;
  host: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  chinaDirectNote: string;
  error?: string;
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const rawBody = await req.json().catch(() => ({}));
  const parsed = ProbeBodySchema.safeParse(rawBody);
  const netCfg = await getNetworkConfig();

  const proxyMode = parsed.success && parsed.data.proxyMode ? parsed.data.proxyMode : netCfg.proxyMode;
  const manualProxyUrl =
    parsed.success && parsed.data.manualProxyUrl !== undefined
      ? (parsed.data.manualProxyUrl ?? '')
      : netCfg.manualProxyUrl;
  const githubApiBase =
    parsed.success && parsed.data.githubApiBase !== undefined
      ? (normalizeHttpUrl(parsed.data.githubApiBase) ?? 'https://api.github.com')
      : netCfg.githubApiBase;

  const envProxy =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    null;

  const effectiveProxyUrl = resolveEffectiveProxyUrl(
    proxyMode,
    manualProxyUrl,
    netCfg.detectedSystemProxy,
    envProxy
  );

  const token = await getEffectiveGithubToken();
  const githubHeaders: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token) {
    githubHeaders.Authorization = `Bearer ${token}`;
  }

  const probes: ProbeTarget[] = [
    {
      key: 'npmmirror',
      label: 'npmmirror 国内镜像',
      host: 'registry.npmmirror.com',
      url: 'https://registry.npmmirror.com/dshmarket',
      method: 'HEAD',
      chinaDirectNote: '国内阿里云 CDN 节点，直连高速稳定；npm 元数据与分版本下载兜底源。',
    },
    {
      key: 'npm',
      label: 'npm 官方下载统计',
      host: 'api.npmjs.org',
      url: 'https://api.npmjs.org/downloads/point/last-day/dshmarket',
      method: 'GET',
      chinaDirectNote: '国内通常可直连（Cloudflare CDN），高峰期偶有波动；元数据已自动镜像兜底。',
    },
    {
      key: 'vscode',
      label: 'VS Code Marketplace',
      host: 'marketplace.visualstudio.com',
      url: 'https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json;api-version=7.1-preview.1',
      },
      body: JSON.stringify({
        filters: [
          {
            criteria: [{ filterType: 7, value: 'esbenp.prettier-vscode' }],
            pageNumber: 1,
            pageSize: 1,
          },
        ],
        assetTypes: [],
        flags: 0x100,
      }),
      chinaDirectNote: '微软 Azure 全球节点，国内直连多数地区可达，延迟约 300–1200ms。',
    },
    {
      key: 'openvsx',
      label: 'Open VSX 市场',
      host: 'open-vsx.org',
      url: 'https://open-vsx.org/api/esbenp/prettier-vscode',
      method: 'GET',
      chinaDirectNote: 'Eclipse 开源扩展市场，国内直连偶发延迟偏高或超时。',
    },
    {
      key: 'dsh_market',
      label: 'DSH 插件市场目录',
      host: 'awesome-dsh-plugin.com',
      url: 'https://awesome-dsh-plugin.com/plugins.json',
      method: 'HEAD',
      chinaDirectNote: '约 22MB 全量目录，已支持 ETag 304 缓存与离线兜底，避免重复拉取。',
    },
    {
      key: 'github',
      label: 'GitHub API（Releases / Stars）',
      host: new URL(rewriteGithubApiUrl('https://api.github.com/rate_limit', githubApiBase)).hostname,
      url: rewriteGithubApiUrl('https://api.github.com/rate_limit', githubApiBase),
      method: 'GET',
      headers: githubHeaders,
      chinaDirectNote: '国内直连 api.github.com 易受阻或超时，建议开启系统代理或配置反向代理地址。',
    },
  ];

  const results: NetworkProbeResult[] = await Promise.all(
    probes.map(async (probe) => {
      const t0 = Date.now();
      try {
        const res = await fetchWithRetry(probe.url, {
          method: probe.method,
          headers: probe.headers,
          body: probe.body,
          timeoutMs: 8_000,
          maxRetries: 0,
          proxyUrlOverride: effectiveProxyUrl,
          disableProxy: !effectiveProxyUrl,
        });
        return {
          key: probe.key,
          label: probe.label,
          host: probe.host,
          ok: true,
          status: res.status,
          latencyMs: Date.now() - t0,
          chinaDirectNote: probe.chinaDirectNote,
        };
      } catch (err) {
        const status = err instanceof HttpError ? err.status : null;
        return {
          key: probe.key,
          label: probe.label,
          host: probe.host,
          ok: false,
          status,
          latencyMs: Date.now() - t0,
          chinaDirectNote: probe.chinaDirectNote,
          error: err instanceof Error ? err.message.slice(0, 140) : '请求失败',
        };
      }
    })
  );

  return NextResponse.json({
    checkedAtMs: Date.now(),
    proxyMode,
    effectiveProxyUrl,
    githubApiBase,
    results,
  });
}
