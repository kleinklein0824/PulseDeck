'use client';

import React, { useState } from 'react';
import { Globe, Network, Shield, Star, Wifi } from 'lucide-react';

type NetworkViewMode = 'both' | 'direct' | 'proxy';

interface PlatformSpec {
  id: string;
  name: string;
  endpoint: string;
  mode: string;
  countsTowardTotal: boolean;
  directBehavior: string;
  proxyBehavior: string;
  fallbackStrategy: string;
  accuracyStars: number;
  accuracyLabel: string;
  accuracyNote: string;
}

const PLATFORM_SPECS: PlatformSpec[] = [
  {
    id: 'npm',
    name: 'npm 官方下载统计',
    endpoint: 'api.npmjs.org/downloads/range · registry.npmjs.org',
    mode: '官方按日时序 (每日 UTC 归档，最长回溯 5 年)',
    countsTowardTotal: true,
    directBehavior:
      'api.npmjs.org 走 Cloudflare CDN，国内多数地区可直连；若 registry.npmjs.org 元数据超时或被阻断，自动降级至国内 registry.npmmirror.com 获取包创建日期与发版记录。',
    proxyBehavior:
      '通过 undici.ProxyAgent 复用系统/手动代理通道，高并发下稳定获取官方按日时序与历史分段（每段最多 365 天自动切片）。',
    fallbackStrategy:
      '元数据自动回退 npmmirror；自动截断到昨日 (utcDaysAgo(1)) 并清理今日未归档零值，杜绝当日断崖。',
    accuracyStars: 5,
    accuracyLabel: '极高 (官方精确日历统计)',
    accuracyNote: '官方直接返回每日下载数；注意上游包含 CI/CD 与镜像同步流量。',
  },
  {
    id: 'npmmirror',
    name: 'npmmirror 国内镜像',
    endpoint: 'registry.npmmirror.com/downloads/range/{start}:{end}/{pkg}',
    mode: '官方按日时序 + 分版本分布 (Top 10 版本/日)',
    countsTowardTotal: true,
    directBehavior:
      '阿里云国内 CDN 节点直连极速稳定（通常 40–180ms），是国内开发者生态与镜像占比的核心一手来源。',
    proxyBehavior:
      '建议在全局 VPN 分流中保持国内域名直连，或在「设置」中按需配置自动系统代理；走海外代理反而增加绕行延迟。',
    fallbackStrategy:
      '单次限流 2 并发 / 250ms 间隔 + 指数退避重试，同时提供版本升级迁移矩阵。',
    accuracyStars: 5,
    accuracyLabel: '极高 (国内第一手精确时序)',
    accuracyNote: '与 npm 官方按日数据独立互补，合并计算无重叠。',
  },
  {
    id: 'github_release',
    name: 'GitHub Releases & Stars',
    endpoint: 'api.github.com/repos/{owner}/{repo} · /releases · /stargazers',
    mode: 'UTC 累计快照求差 + Stargazers 时间戳采样',
    countsTowardTotal: true,
    directBehavior:
      '国内直连 api.github.com 易超时或丢包。支持配置 GitHub API 反代基址（Settings → 网络配置），发现阶段探测 package.json 优先走 cdn.jsdelivr.net 加速兜底。',
    proxyBehavior:
      '桌面端自动读取 Windows/macOS 系统代理（resolveProxy("https://api.github.com")）经由 undici.ProxyAgent 稳定访问，配合 PAT 令牌可享 5,000 次/小时配额。',
    fallbackStrategy:
      '支持 Link 分页全量汇总 Releases 附件下载；无 Token 时限额 60 次/小时，轻量轮询在剩余 ≤10 次时自动保护配额。',
    accuracyStars: 4,
    accuracyLabel: '高 (官方快照 + 采样曲线)',
    accuracyNote:
      '累计下载与当前 Stars 为官方实时精确值；日增量为跨日快照求差，>40k Stars 仓库受 REST 400 页上限限制按 10 页均匀采样。',
  },
  {
    id: 'vscode',
    name: 'VS Code Marketplace',
    endpoint: 'marketplace.visualstudio.com/_apis/public/gallery/extensionquery',
    mode: 'UTC 累计快照求差 (独立拆分 installs 与 updateCount)',
    countsTowardTotal: true,
    directBehavior:
      '微软 Azure 全球节点，国内直连大多数运营商可达（约 300–1200ms），但高峰期可能出现偶发波动。',
    proxyBehavior:
      '走代理通道延迟更平稳（通常 150–400ms），支持 3 次指数退避重试与 12 秒超时保护。',
    fallbackStrategy:
      '默认仅统计纯安装量 (install)，将自动更新 (updateCount) 存为副指标供切换「含更新」，避免虚高。',
    accuracyStars: 4,
    accuracyLabel: '中高 (累计精准 · 日增为快照差)',
    accuracyNote: '累计安装数为官方权威值；由于官方不提供历史日曲线，历史日增量依赖每日定时快照差分。',
  },
  {
    id: 'openvsx',
    name: 'Open VSX Registry',
    endpoint: 'open-vsx.org/api/{namespace}/{extension}',
    mode: 'UTC 累计快照求差',
    countsTowardTotal: true,
    directBehavior:
      'Eclipse 基金会欧洲节点，国内直连偶发延迟偏高或 TLS 握手超时（12 秒超时 + 最多 3 次退避重试）。',
    proxyBehavior:
      '开启 VPN / 系统代理后显著降低超时率，适合作为 Cursor / Windsurf / VSCodium 分发统计。',
    fallbackStrategy:
      '自动记录评分与评论数；若连续漏抓多日，由差分引擎线性均摊补齐断档。',
    accuracyStars: 4,
    accuracyLabel: '中高 (累计精准 · 依赖持续抓取)',
    accuracyNote: '无按日历史接口，接入首日为基线（日增记 0），次日起按累计差值计算真实日增量。',
  },
  {
    id: 'dsh_market',
    name: 'dsh-market 插件市场目录',
    endpoint: 'awesome-dsh-plugin.com/plugins.json · cdn.dsh.so/plugin/@owner/name.json',
    mode: '元数据对账快照 (countsTowardTotal = false)',
    countsTowardTotal: false,
    directBehavior:
      '约 22MB 全量目录 JSON，国内直连耗时较长；已内置 6 小时本地索引缓存 (dsh-catalog-index.json) 与 HTTP ETag 304 协商，网络异常时自动回退本地缓存。',
    proxyBehavior:
      '代理下首次拉取更快（60 秒超时保护），后续 6 小时内零网络开销命中本地紧凑缓存。',
    fallbackStrategy:
      '严格不计入总下载量，仅用于全站排名、分类排名、dsh.so 审计标签及与本地 npm+npmmirror 30 日总量对账。',
    accuracyStars: 5,
    accuracyLabel: '高 (官方目录对账基准)',
    accuracyNote: '因目录 30d 数字已聚合 npm + npmmirror，强制防重隔离以确保总盘不被翻倍计算。',
  },
];

export function NetworkComparisonSection() {
  const [view, setView] = useState<NetworkViewMode>('both');

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Network className="h-4 w-4 text-brand-text" />
            <span>各数据源采集方式与网络模式对比（国内直连 vs VPN / 代理）</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            不同平台 API 分布在不同 CDN 与地区，PulseDeck 针对国内直连与代理网络分别设计了代理探测、镜像降级与 ETag 缓存链路。
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 text-xs shrink-0">
          {[
            { id: 'both' as const, label: '全对比矩阵' },
            { id: 'direct' as const, label: '国内无代理直连' },
            { id: 'proxy' as const, label: 'VPN / 系统代理' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setView(tab.id)}
              className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                view === tab.id
                  ? 'bg-[var(--surface)] text-[var(--fg)] font-medium border border-[var(--border)] shadow-xs'
                  : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Proxy priority chain explanation */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-1">
          <div className="font-medium flex items-center gap-1.5">
            <Wifi className="h-3.5 w-3.5 text-emerald-500" />
            <span>1. 代理路由优先级链</span>
          </div>
          <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
            当 <code className="font-mono text-[var(--fg)]">proxyMode=auto</code> 时，按{' '}
            <code className="font-mono text-[var(--fg)]">手动代理 &gt; 桌面系统代理 &gt; 环境变量 &gt; 直连</code>{' '}
            自动决策；桌面版启动时调用 Electron <code className="font-mono">resolveProxy</code> 自动探测 Clash / v2ray 等系统代理并经由{' '}
            <code className="font-mono">undici.ProxyAgent</code> 调度。
          </p>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-1">
          <div className="font-medium flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5 text-sky-500" />
            <span>2. 国内无代理自愈降级</span>
          </div>
          <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
            npm 元数据请求 <code className="font-mono">registry.npmjs.org</code> 失败时自动回退{' '}
            <code className="font-mono">registry.npmmirror.com</code>；GitHub <code className="font-mono">package.json</code> 探测优先走{' '}
            <code className="font-mono">cdn.jsdelivr.net</code>；支持配置 GitHub API 反代基址替代直连。
          </p>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-1">
          <div className="font-medium flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-amber-500" />
            <span>3. 域名级并发限流与重试</span>
          </div>
          <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
            内置 HostLimiter 按主机限流（npm / npmmirror 2 并发 250ms 间隔，GitHub / VS Code 3 并发 150ms），遇到 408/429/5xx 自动遵循{' '}
            <code className="font-mono">Retry-After</code> 或指数退避重试最多 3 次。
          </p>
        </div>
      </div>

      {/* Platform cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {PLATFORM_SPECS.map((spec) => (
          <div
            key={spec.id}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)]/50 p-3.5 space-y-2.5 text-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-semibold flex items-center gap-2">
                  <span>{spec.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                      spec.countsTowardTotal
                        ? 'border-brand-border bg-brand-soft text-brand-text'
                        : 'border-[var(--border)] text-[var(--fg-muted)]'
                    }`}
                  >
                    {spec.countsTowardTotal ? '计入总盘' : '防重隔离'}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-[var(--fg-muted)] mt-0.5">
                  {spec.endpoint}
                </div>
              </div>

              <div className="flex items-center gap-1 text-amber-500 shrink-0" title={spec.accuracyNote}>
                {Array.from({ length: 5 }, (_, i) => (
                  <Star
                    key={i}
                    className={`h-3 w-3 ${
                      i < spec.accuracyStars ? 'fill-amber-500 text-amber-500' : 'text-[var(--border)]'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="text-[11px] text-[var(--fg-muted)]">
              <strong className="text-[var(--fg)]">采集模式：</strong>
              {spec.mode}
            </div>

            {(view === 'both' || view === 'direct') && (
              <div className="rounded border border-[var(--border)] bg-[var(--surface)]/70 p-2 text-[11px] leading-relaxed">
                <span className="font-semibold text-sky-500">国内直连：</span>
                <span className="text-[var(--fg-muted)]">{spec.directBehavior}</span>
              </div>
            )}

            {(view === 'both' || view === 'proxy') && (
              <div className="rounded border border-[var(--border)] bg-[var(--surface)]/70 p-2 text-[11px] leading-relaxed">
                <span className="font-semibold text-emerald-500">VPN / 代理：</span>
                <span className="text-[var(--fg-muted)]">{spec.proxyBehavior}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] border-t border-[var(--border)]/70">
              <span className="text-[var(--fg-muted)]">
                <strong className="text-[var(--fg)]">可靠度：</strong>
                {spec.accuracyLabel}
              </span>
              <span className="text-[10px] text-[var(--fg-muted)]">{spec.accuracyNote}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
