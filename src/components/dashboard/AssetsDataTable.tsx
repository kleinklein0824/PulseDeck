'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowUpDown, ExternalLink, Search } from 'lucide-react';
import { formatCompactNumber, formatNumber, formatRelativeTime } from '@/lib/format';
import { MiniSparkline } from './MiniSparkline';

export interface AssetRow {
  id: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  platform: string;
  platformLabel: string;
  platformColor: string;
  identifier: string;
  displayName: string;
  countsTowardTotal: boolean;
  latestVersion: string | null;
  cumulative: number;
  installsOnly: number | null;
  updatesOnly: number | null;
  dailyAvg: number;
  periodDownloads: number;
  latestDayDownloads: number;
  sparkline7d: number[];
  ratingAvg: number | null;
  ratingCount: number | null;
  stars: number | null;
  marketRank: number | null;
  externalUrl: string | null;
  lastSyncedAt: number | null;
  lastSyncStatus: string;
  lastSyncError: string | null;
}

const columnHelper = createColumnHelper<AssetRow>();

export function AssetsDataTable({ assets }: { assets: AssetRow[] }) {
  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'cumulative', desc: true },
  ]);

  const platforms = useMemo(
    () => Array.from(new Set(assets.map((a) => a.platform))),
    [assets]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets.filter((a) => {
      if (platformFilter !== 'all' && a.platform !== platformFilter) return false;
      if (!q) return true;
      return (
        a.displayName.toLowerCase().includes(q) ||
        a.identifier.toLowerCase().includes(q) ||
        a.projectName.toLowerCase().includes(q)
      );
    });
  }, [assets, search, platformFilter]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('displayName', {
        header: '资产 / 所属项目',
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="min-w-[180px]">
              <div className="flex items-center gap-1.5 font-medium text-xs">
                <Link
                  href={`/projects/${row.projectSlug}`}
                  className="hover:underline truncate max-w-[220px]"
                >
                  {row.identifier}
                </Link>
                {row.externalUrl && (
                  <a
                    href={row.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                    aria-label="外部链接"
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <div className="text-[11px] text-[var(--fg-muted)] flex items-center gap-1.5">
                <span>{row.projectName}</span>
                {!row.countsTowardTotal && (
                  <span className="px-1 py-0.2 rounded border border-[var(--border)] text-[10px]">
                    仅元数据
                  </span>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('platformLabel', {
        header: '平台',
        cell: (info) => {
          const row = info.row.original;
          return (
            <span
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium border"
              style={{
                borderColor: `${row.platformColor}44`,
                backgroundColor: `${row.platformColor}14`,
                color: row.platformColor,
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ backgroundColor: row.platformColor }}
              />
              {row.platformLabel}
            </span>
          );
        },
      }),
      columnHelper.accessor('latestVersion', {
        header: '最新版本',
        cell: (info) => (
          <span className="font-mono text-xs text-[var(--fg-muted)]">
            {info.getValue() ? `v${info.getValue()}` : '—'}
          </span>
        ),
      }),
      columnHelper.display({
        id: 'sparkline',
        header: '近 7 日趋势',
        cell: (info) => {
          const row = info.row.original;
          return row.countsTowardTotal ? (
            <MiniSparkline data={row.sparkline7d} color={row.platformColor} />
          ) : (
            <span className="text-[11px] font-mono text-[var(--fg-muted)]">
              Rank #{row.marketRank ?? '—'}
            </span>
          );
        },
      }),
      columnHelper.accessor('dailyAvg', {
        header: '区间日均',
        cell: (info) => {
          const row = info.row.original;
          return (
            <span className="font-mono text-xs tabular-nums">
              {row.countsTowardTotal ? formatNumber(info.getValue()) : '—'}
            </span>
          );
        },
      }),
      columnHelper.accessor('cumulative', {
        header: '累计总量',
        cell: (info) => {
          const row = info.row.original;
          return (
            <div className="font-mono text-xs tabular-nums">
              <div className="font-medium">{formatNumber(info.getValue())}</div>
              {row.platform === 'vscode' && row.installsOnly !== null && (
                <div className="text-[10px] text-[var(--fg-muted)]">
                  安装 {formatCompactNumber(row.installsOnly)} · 更新{' '}
                  {formatCompactNumber(row.updatesOnly)}
                </div>
              )}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: 'reputation',
        header: '评分 / Stars',
        cell: (info) => {
          const row = info.row.original;
          if (row.ratingAvg !== null) {
            return (
              <span className="font-mono text-xs">
                {row.ratingAvg}★ ({formatCompactNumber(row.ratingCount)})
              </span>
            );
          }
          if (row.stars !== null) {
            return <span className="font-mono text-xs">★ {formatNumber(row.stars)}</span>;
          }
          return <span className="text-xs text-[var(--fg-muted)]">—</span>;
        },
      }),
      columnHelper.accessor('lastSyncStatus', {
        header: '抓取状态',
        cell: (info) => {
          const row = info.row.original;
          const st = info.getValue();
          const badgeClass =
            st === 'ok'
              ? 'text-emerald-500 border-emerald-500/30 bg-emerald-500/10'
              : st === 'error'
                ? 'text-red-500 border-red-500/30 bg-red-500/10'
                : 'text-zinc-400 border-[var(--border)] bg-[var(--bg)]';
          return (
            <div className="space-y-0.5">
              <span
                className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-mono border ${badgeClass}`}
                title={row.lastSyncError ?? undefined}
              >
                {st}
              </span>
              <div className="text-[10px] text-[var(--fg-muted)] font-mono">
                {formatRelativeTime(row.lastSyncedAt)}
              </div>
            </div>
          );
        },
      }),
    ],
    []
  );

  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  return (
    <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">资产明细排行</h3>
          <span className="text-xs font-mono text-[var(--fg-muted)]">
            ({filtered.length} 个监控目标)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-[var(--fg-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索包名 / 插件 ID..."
              className="h-8 pl-8 pr-3 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)] focus:outline-none w-48"
            />
          </div>

          <select
            aria-label="按平台筛选"
            value={platformFilter}
            onChange={(e) => setPlatformFilter(e.target.value)}
            className="h-8 px-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)] focus:outline-none"
          >
            <option value="all">全部平台</option>
            {platforms.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id} className="border-b border-[var(--border)] text-[11px] text-[var(--fg-muted)]">
                {hg.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  return (
                    <th key={header.id} className="py-2.5 px-3 font-medium whitespace-nowrap">
                      {canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex items-center gap-1 hover:text-[var(--fg)] cursor-pointer"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-8 text-center text-xs text-[var(--fg-muted)]">
                  暂无匹配的监控目标
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-[var(--surface-muted)]/40 transition-colors">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="py-2.5 px-3 whitespace-nowrap">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
