'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Compass, ExternalLink, Plus, Search, Star } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import { SmartDiscoveryModal } from '@/components/targets/SmartDiscoveryModal';
import { formatCompactNumber, formatNumber } from '@/lib/format';

interface ExploreItem {
  name: string;
  owner: string;
  repoKey: string;
  npm: string | null;
  version: string | null;
  stars: number | null;
  downloads: number | null;
  downloadsNpm: number | null;
  downloadsNpmmirror: number | null;
  mirrorSharePct: number | null;
  category: string | null;
  marketRank: number | null;
  page: string | null;
  description: string | null;
  monitoredProjectSlug: string | null;
}

interface ExplorePayload {
  totalCatalogEntries: number;
  matchedCount: number;
  categories: Array<{ name: string; count: number }>;
  items: ExploreItem[];
}

export default function ExplorePage() {
  const { authenticated, setLoginModalOpen } = useAdminAuth();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<'downloads' | 'stars' | 'mirror_share'>('downloads');
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [discoverQuery, setDiscoverQuery] = useState('');

  const exploreQuery = useQuery<ExplorePayload>({
    queryKey: ['explore', search, category, sort],
    queryFn: async () => {
      const sp = new URLSearchParams({ sort, limit: '50' });
      if (search.trim()) sp.set('q', search.trim());
      if (category) sp.set('category', category);
      const res = await fetch(`/api/explore?${sp.toString()}`);
      if (!res.ok) throw new Error('Failed to load catalog');
      return res.json();
    },
  });

  function handleMonitor(item: ExploreItem) {
    if (!authenticated) {
      setLoginModalOpen(true);
      return;
    }
    const q = item.repoKey.includes('/') ? `https://github.com/${item.repoKey}` : item.npm || item.name;
    setDiscoverQuery(q);
    setDiscoverOpen(true);
  }

  const data = exploreQuery.data;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold flex items-center gap-2">
            <Compass className="h-4 w-4 text-brand-text" />
            <span>dsh-market 生态榜单与竞品雷达</span>
            {data && (
              <span className="text-xs font-mono text-[var(--fg-muted)]">
                ({formatNumber(data.totalCatalogEntries)} 款插件)
              </span>
            )}
          </h1>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            检索全站 30 日下载榜、GitHub Stars 榜及中国区 npmmirror 占比，一键接入监控你的项目或竞品。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--fg-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索插件名 / owner/repo / npm..."
              className="h-8 pl-8 pr-3 rounded-md bg-[var(--bg)] border border-[var(--border)] w-56 focus:outline-none"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="h-8 px-2.5 rounded-md bg-[var(--bg)] border border-[var(--border)]"
          >
            <option value="">全部分类</option>
            {(data?.categories ?? []).map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.count})
              </option>
            ))}
          </select>

          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="h-8 px-2.5 rounded-md bg-[var(--bg)] border border-[var(--border)]"
          >
            <option value="downloads">按 30 日下载排行</option>
            <option value="stars">按 GitHub Stars 排行</option>
            <option value="mirror_share">按中国镜像占比排行</option>
          </select>
        </div>
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[11px] text-[var(--fg-muted)]">
              <th className="py-2.5 px-3">全站排名</th>
              <th className="py-2.5 px-3">插件 / 仓库</th>
              <th className="py-2.5 px-3">分类</th>
              <th className="py-2.5 px-3">30d 总下载</th>
              <th className="py-2.5 px-3">npm / npmmirror</th>
              <th className="py-2.5 px-3">国内镜像占比</th>
              <th className="py-2.5 px-3">GitHub Stars</th>
              <th className="py-2.5 px-3">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {exploreQuery.isLoading ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--fg-muted)]">
                  正在加载 dsh-market 生态目录...
                </td>
              </tr>
            ) : !data || data.items.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-10 text-center text-[var(--fg-muted)]">
                  没有匹配的插件记录
                </td>
              </tr>
            ) : (
              data.items.map((item) => (
                <tr key={`${item.repoKey}-${item.name}`} className="hover:bg-[var(--surface-muted)]/40">
                  <td className="py-2.5 px-3 font-mono text-[var(--fg-muted)]">
                    #{item.marketRank ?? '—'}
                  </td>
                  <td className="py-2.5 px-3 max-w-[260px]">
                    <div className="flex items-center gap-1.5 font-medium">
                      <span className="truncate">{item.name}</span>
                      {item.version && (
                        <span className="font-mono text-[10px] text-[var(--fg-muted)]">
                          v{item.version}
                        </span>
                      )}
                      {item.page && (
                        <a
                          href={item.page}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--fg-muted)] truncate">
                      {item.repoKey} {item.npm ? `· ${item.npm}` : ''}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    {item.category ? (
                      <span className="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-[10px]">
                        {item.category}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-medium tabular-nums">
                    {formatNumber(item.downloads)}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-[var(--fg-muted)] tabular-nums">
                    {formatCompactNumber(item.downloadsNpm)} / {formatCompactNumber(item.downloadsNpmmirror)}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {item.mirrorSharePct !== null ? `${item.mirrorSharePct}%` : '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {item.stars !== null ? (
                      <span className="inline-flex items-center gap-1">
                        <Star className="h-3 w-3 text-amber-500" />
                        {formatNumber(item.stars)}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {item.monitoredProjectSlug ? (
                      <Link
                        href={`/projects/${encodeURIComponent(item.monitoredProjectSlug)}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-brand-border bg-brand-soft text-brand-text"
                      >
                        <Check className="h-3 w-3" />
                        <span>已监控</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleMonitor(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[var(--border)] hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>加入监控</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <SmartDiscoveryModal
        open={discoverOpen}
        onClose={() => setDiscoverOpen(false)}
        initialQuery={discoverQuery}
        onCreated={async () => {
          await queryClient.invalidateQueries({ queryKey: ['explore'] });
          await queryClient.invalidateQueries({ queryKey: ['overview'] });
        }}
      />
    </div>
  );
}
