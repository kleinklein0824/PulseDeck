'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
  ChevronUp,
  Crown,
  ExternalLink,
  Medal,
  Pin,
  Search,
  Star,
  Trophy,
} from 'lucide-react';
import { PLATFORM_COLORS, PLATFORM_LABELS, type PlatformType } from '@/collectors/types';
import { formatCompactNumber, formatNumber } from '@/lib/format';
import {
  OBJECT_TYPE_LABELS,
  OBJECT_TYPE_ORDER,
  sortRankedProjects,
  type ProjectObjectType,
  type ProjectRankSortKey,
  type RankedProjectItem,
} from '@/lib/project-ranking';

interface ProjectRankingBoardProps {
  rankings: RankedProjectItem[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  rangeDays: number;
}

const SORT_TABS: Array<{ key: ProjectRankSortKey; label: string }> = [
  { key: 'score', label: '综合影响力' },
  { key: 'downloads', label: '累计下载' },
  { key: 'stars', label: 'GitHub Stars' },
  { key: 'recent7d', label: '近 7 日热度' },
  { key: 'growth', label: '增速黑马' },
  { key: 'channels', label: '渠道覆盖' },
];

const GRADE_STYLE: Record<RankedProjectItem['grade'], string> = {
  S: 'border-amber-500/40 bg-amber-500/15 text-amber-500',
  A: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500',
  B: 'border-sky-500/40 bg-sky-500/15 text-sky-500',
  C: 'border-[var(--border)] bg-[var(--surface-muted)] text-[var(--fg-muted)]',
};

function MiniSparkline({ values }: { values: number[] }) {
  const safe = values.length > 1 ? values : [0, ...values];
  const max = Math.max(1, ...safe);
  const w = 64;
  const h = 20;
  const points = safe
    .map((v, i) => {
      const x = (i / Math.max(1, safe.length - 1)) * w;
      const y = h - (Math.max(0, v) / max) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="shrink-0 text-brand-text"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function getMetricValue(item: RankedProjectItem, sortBy: ProjectRankSortKey): number {
  switch (sortBy) {
    case 'score':
      return item.compositeScore;
    case 'downloads':
      return item.totalCumulative;
    case 'stars':
      return item.stars;
    case 'recent7d':
      return item.last7dDownloads;
    case 'growth':
      return Math.max(0, item.growth7dPct ?? 0);
    case 'channels':
      return item.platforms.length;
    default:
      return item.totalCumulative;
  }
}

function formatPrimaryMetric(item: RankedProjectItem, sortBy: ProjectRankSortKey): {
  value: string;
  caption: string;
} {
  switch (sortBy) {
    case 'score':
      return { value: `${item.compositeScore}`, caption: `综合分 · ${item.grade} 级` };
    case 'downloads':
      return { value: formatCompactNumber(item.totalCumulative), caption: '累计下载' };
    case 'stars':
      return { value: formatCompactNumber(item.stars), caption: 'GitHub Stars' };
    case 'recent7d':
      return { value: formatCompactNumber(item.last7dDownloads), caption: '近 7 日下载' };
    case 'growth':
      return {
        value:
          item.growth7dPct === null
            ? '—'
            : `${item.growth7dPct >= 0 ? '+' : ''}${item.growth7dPct}%`,
        caption: '7 日环比增速',
      };
    case 'channels':
      return {
        value: `${item.platforms.length} 渠道`,
        caption: `${item.targetCount} 个目标`,
      };
    default:
      return { value: formatCompactNumber(item.totalCumulative), caption: '累计下载' };
  }
}

export function ProjectRankingBoard({
  rankings,
  selectedProjectId,
  onSelectProject,
  rangeDays,
}: ProjectRankingBoardProps) {
  const [sortBy, setSortBy] = useState<ProjectRankSortKey>('score');
  const [direction, setDirection] = useState<'desc' | 'asc'>('desc');
  const [objectFilter, setObjectFilter] = useState<'all' | ProjectObjectType>('all');
  const [keyword, setKeyword] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const objectCounts = useMemo(() => {
    const map = new Map<ProjectObjectType, number>();
    for (const r of rankings) {
      map.set(r.primaryObjectType, (map.get(r.primaryObjectType) ?? 0) + 1);
    }
    return map;
  }, [rankings]);

  const sortedAndFiltered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    const filtered = rankings.filter((r) => {
      if (objectFilter !== 'all' && r.primaryObjectType !== objectFilter) {
        return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        (r.repoUrl ?? '').toLowerCase().includes(q)
      );
    });
    return sortRankedProjects(filtered, sortBy, direction);
  }, [rankings, sortBy, direction, objectFilter, keyword]);

  const selectedRankInfo = useMemo(() => {
    if (!selectedProjectId) return null;
    const byDownloads = sortRankedProjects(rankings, 'downloads', 'desc');
    const byStars = sortRankedProjects(rankings, 'stars', 'desc');
    const dlIdx = byDownloads.findIndex((p) => p.id === selectedProjectId);
    const starIdx = byStars.findIndex((p) => p.id === selectedProjectId);
    const item = rankings.find((p) => p.id === selectedProjectId);
    if (!item) return null;
    return {
      name: item.name,
      dlRank: dlIdx >= 0 ? dlIdx + 1 : null,
      starRank: starIdx >= 0 ? starIdx + 1 : null,
      grade: item.grade,
    };
  }, [rankings, selectedProjectId]);

  const topMaxVal = useMemo(() => {
    if (sortedAndFiltered.length === 0) return 1;
    return Math.max(
      1,
      ...sortedAndFiltered.map((item) => getMetricValue(item, sortBy))
    );
  }, [sortedAndFiltered, sortBy]);

  if (rankings.length === 0) return null;

  const showPodium = sortedAndFiltered.length >= 2 && direction === 'desc';
  const podiumItems = showPodium ? sortedAndFiltered.slice(0, 3) : [];
  const visibleRows = showAll ? sortedAndFiltered : sortedAndFiltered.slice(0, 10);

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3.5 shadow-[var(--card-shadow)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Trophy className="h-4 w-4 text-amber-500" />
            <span>项目与仓库自动排行 · Auto Leaderboard</span>
          </h2>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]">
            {rankings.length} 个项目 · 近 {rangeDays} 天视角
          </span>
          {selectedRankInfo && (
            <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-brand-border bg-brand-soft text-brand-text">
              当前聚焦：{selectedRankInfo.name} · 下载榜 #{selectedRankInfo.dlRank ?? '—'} · Stars 榜 #
              {selectedRankInfo.starRank ?? '—'} · {selectedRankInfo.grade} 级
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="h-7 px-2.5 rounded-md text-xs border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1 cursor-pointer"
        >
          {collapsed ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>展开排行榜</span>
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>收起</span>
            </>
          )}
        </button>
      </div>

      {!collapsed && (
        <>
          {/* Controls Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="inline-flex flex-wrap items-center rounded-md border border-[var(--border)] bg-[var(--bg)] p-0.5 gap-0.5">
                {SORT_TABS.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSortBy(tab.key)}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                      sortBy === tab.key
                        ? 'bg-brand text-brand-fg'
                        : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setDirection((d) => (d === 'desc' ? 'asc' : 'desc'))}
                title={direction === 'desc' ? '当前降序，点击切换升序' : '当前升序，点击切换降序'}
                className="h-7 px-2 rounded-md border border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1 cursor-pointer"
              >
                {direction === 'desc' ? (
                  <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                ) : (
                  <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                )}
                <span>{direction === 'desc' ? '降序' : '升序'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex flex-wrap items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setObjectFilter('all')}
                  className={`px-2 py-1 rounded-md border cursor-pointer ${
                    objectFilter === 'all'
                      ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                  }`}
                >
                  全部对象 ({rankings.length})
                </button>
                {OBJECT_TYPE_ORDER.map((ot) => {
                  const cnt = objectCounts.get(ot) ?? 0;
                  if (cnt === 0) return null;
                  return (
                    <button
                      key={ot}
                      type="button"
                      onClick={() => setObjectFilter(ot)}
                      className={`px-2 py-1 rounded-md border cursor-pointer ${
                        objectFilter === ot
                          ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                          : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)]'
                      }`}
                    >
                      {OBJECT_TYPE_LABELS[ot]} ({cnt})
                    </button>
                  );
                })}
              </div>

              {rankings.length >= 6 && (
                <div className="relative">
                  <Search className="h-3 w-3 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
                  <input
                    type="text"
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="过滤项目..."
                    className="h-7 pl-7 pr-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)] w-36 focus:outline-none focus:ring-1 focus:ring-brand-ring"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Top 3 Podium Cards */}
          {showPodium && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {podiumItems.map((item, idx) => {
                const rank = idx + 1;
                const isSelected = selectedProjectId === item.id;
                const primary = formatPrimaryMetric(item, sortBy);
                const podiumBorder =
                  rank === 1
                    ? 'border-amber-500/45 bg-amber-500/[0.06]'
                    : rank === 2
                      ? 'border-slate-400/40 bg-slate-400/[0.05]'
                      : 'border-orange-500/35 bg-orange-500/[0.05]';
                const badgeColor =
                  rank === 1
                    ? 'text-amber-500'
                    : rank === 2
                      ? 'text-slate-400'
                      : 'text-orange-400';

                return (
                  <div
                    key={item.id}
                    onClick={() => onSelectProject(isSelected ? '' : item.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectProject(isSelected ? '' : item.id);
                      }
                    }}
                    className={`rounded-lg border p-3.5 space-y-2.5 transition-all cursor-pointer hover:border-brand-border ${
                      isSelected ? 'ring-1 ring-brand-ring border-brand-border' : podiumBorder
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`inline-flex items-center gap-1 font-mono text-xs font-bold ${badgeColor}`}>
                          {rank === 1 ? (
                            <Crown className="h-4 w-4" />
                          ) : (
                            <Medal className="h-4 w-4" />
                          )}
                          <span>#{rank}</span>
                        </span>
                        <span className="font-semibold text-sm truncate">{item.name}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded border ${GRADE_STYLE[item.grade]}`}
                        >
                          {item.grade}
                        </span>
                        <Link
                          href={`/projects/${encodeURIComponent(item.slug)}`}
                          onClick={(e) => e.stopPropagation()}
                          title="打开项目详情页"
                          className="text-[var(--fg-muted)] hover:text-brand-text p-0.5"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>

                    <div className="flex items-end justify-between gap-2">
                      <div>
                        <div className="text-xl font-bold font-mono tabular-nums tracking-tight">
                          {primary.value}
                        </div>
                        <div className="text-[11px] text-[var(--fg-muted)]">{primary.caption}</div>
                      </div>
                      <MiniSparkline values={item.sparkline7d} />
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--border)] text-[11px] text-[var(--fg-muted)]">
                      <div className="flex items-center gap-2 font-mono">
                        <span>下载 {formatCompactNumber(item.totalCumulative)}</span>
                        <span className="inline-flex items-center gap-0.5">
                          <Star className="h-3 w-3 text-amber-500" />
                          {formatCompactNumber(item.stars)}
                        </span>
                        {item.growth7dPct !== null && (
                          <span
                            className={
                              item.growth7dPct >= 0 ? 'text-emerald-500' : 'text-red-500'
                            }
                          >
                            {item.growth7dPct >= 0 ? '+' : ''}
                            {item.growth7dPct}%
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {item.platforms.slice(0, 4).map((plat) => (
                          <span
                            key={plat}
                            title={PLATFORM_LABELS[plat as PlatformType] ?? plat}
                            className="h-2 w-2 rounded-full"
                            style={{
                              backgroundColor:
                                PLATFORM_COLORS[plat as PlatformType] ?? '#71717A',
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Full Leaderboard Table Rows */}
          {sortedAndFiltered.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--fg-muted)] border border-dashed border-[var(--border)] rounded-md">
              没有匹配当前筛选条件的项目
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--bg)]/60 overflow-hidden">
              {visibleRows.map((item, idx) => {
                const rank = idx + 1;
                const isSelected = selectedProjectId === item.id;
                const curVal = getMetricValue(item, sortBy);
                const pctBar = Math.max(
                  curVal > 0 ? 4 : 0,
                  Math.round((curVal / topMaxVal) * 100)
                );

                return (
                  <div
                    key={item.id}
                    className={`px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-colors hover:bg-[var(--surface-muted)]/55 ${
                      isSelected ? 'bg-brand-soft/60' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className={`w-7 text-center font-mono font-bold shrink-0 ${
                          rank <= 3 && direction === 'desc'
                            ? 'text-brand-text'
                            : 'text-[var(--fg-muted)]'
                        }`}
                      >
                        #{rank}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.isPinned && (
                            <Pin className="h-3 w-3 text-brand-text shrink-0" />
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectProject(isSelected ? '' : item.id)}
                            className="font-semibold hover:text-brand-text truncate text-left cursor-pointer"
                          >
                            {item.name}
                          </button>
                          <span className="text-[10px] px-1.5 py-0.2 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] shrink-0">
                            {OBJECT_TYPE_LABELS[item.primaryObjectType]}
                          </span>
                          <div className="flex items-center gap-1">
                            {item.platforms.map((plat) => (
                              <span
                                key={plat}
                                title={PLATFORM_LABELS[plat as PlatformType] ?? plat}
                                className="h-1.5 w-1.5 rounded-full"
                                style={{
                                  backgroundColor:
                                    PLATFORM_COLORS[plat as PlatformType] ?? '#71717A',
                                }}
                              />
                            ))}
                          </div>
                        </div>

                        <div className="h-1.5 w-full max-w-md rounded-full bg-[var(--surface-muted)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-brand transition-all duration-300"
                            style={{ width: `${pctBar}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 sm:gap-4 font-mono text-[11px] shrink-0">
                      <div className="text-right min-w-[68px]">
                        <div className="font-semibold text-[var(--fg)]">
                          {formatNumber(item.totalCumulative)}
                        </div>
                        <div className="text-[10px] text-[var(--fg-muted)]">累计下载</div>
                      </div>

                      <div className="text-right min-w-[56px]">
                        <div className="font-medium text-[var(--fg)]">
                          {formatNumber(item.last7dDownloads)}
                        </div>
                        <div className="text-[10px] text-[var(--fg-muted)]">近 7 日</div>
                      </div>

                      <div className="text-right min-w-[52px]">
                        <div className="font-medium text-amber-500">
                          ★ {formatNumber(item.stars)}
                        </div>
                        <div className="text-[10px] text-[var(--fg-muted)]">Stars</div>
                      </div>

                      <div className="text-right min-w-[54px]">
                        <div
                          className={
                            item.growth7dPct === null
                              ? 'text-[var(--fg-muted)]'
                              : item.growth7dPct >= 0
                                ? 'text-emerald-500'
                                : 'text-red-500'
                          }
                        >
                          {item.growth7dPct === null
                            ? '—'
                            : `${item.growth7dPct >= 0 ? '+' : ''}${item.growth7dPct}%`}
                        </div>
                        <div className="text-[10px] text-[var(--fg-muted)]">7d 增速</div>
                      </div>

                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${GRADE_STYLE[item.grade]}`}
                        title={`综合影响力评分 ${item.compositeScore}/100`}
                      >
                        {item.compositeScore} · {item.grade}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onSelectProject(isSelected ? '' : item.id)}
                          className={`h-7 px-2 rounded border text-[11px] font-sans cursor-pointer ${
                            isSelected
                              ? 'border-brand-border bg-brand-soft text-brand-text'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                          }`}
                        >
                          {isSelected ? '取消聚焦' : '聚焦'}
                        </button>
                        <Link
                          href={`/projects/${encodeURIComponent(item.slug)}`}
                          className="h-7 px-2 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center font-sans text-[11px]"
                        >
                          详情
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {sortedAndFiltered.length > 10 && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                className="h-7 px-3 rounded-md text-xs border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
              >
                {showAll
                  ? '仅显示 Top 10'
                  : `展开全部 (${sortedAndFiltered.length} 个项目)`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
