'use client';

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Check,
  ChevronDown,
  Layers,
  Pin,
  Search,
  Star,
} from 'lucide-react';
import { formatCompactNumber } from '@/lib/format';
import {
  groupProjectsByObjectType,
  OBJECT_TYPE_LABELS,
  type ProjectGrade,
  type ProjectObjectType,
  type ProjectSelectSortMode,
} from '@/lib/project-ranking';

export interface ProjectSelectOption {
  id: string;
  slug: string;
  name: string;
  repoUrl?: string | null;
  sortOrder?: number;
  isPinned?: boolean;
  totalCumulative?: number;
  stars?: number;
  last7dDownloads?: number;
  platforms?: string[];
  primaryObjectType?: ProjectObjectType;
  targetCount?: number;
  grade?: ProjectGrade;
}

interface ProjectSmartSelectProps {
  projects: ProjectSelectOption[];
  value: string;
  onChange: (value: string) => void;
  valueKey?: 'id' | 'slug';
  includeAllOption?: boolean;
  allOptionValue?: string;
  allOptionLabel?: string;
  ariaLabel?: string;
  className?: string;
}

const SORT_STORAGE_KEY = 'pulsedeck_project_select_sort';
const sortListeners = new Set<() => void>();

function subscribeSortMode(cb: () => void): () => void {
  sortListeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SORT_STORAGE_KEY) cb();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    sortListeners.delete(cb);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getClientSortMode(): ProjectSelectSortMode {
  if (typeof window === 'undefined') return 'downloads';
  const raw = window.localStorage.getItem(SORT_STORAGE_KEY);
  if (
    raw === 'downloads' ||
    raw === 'stars' ||
    raw === 'object_type' ||
    raw === 'name'
  ) {
    return raw;
  }
  return 'downloads';
}

function getServerSortMode(): ProjectSelectSortMode {
  return 'downloads';
}

function setPersistedSortMode(mode: ProjectSelectSortMode) {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, mode);
    } catch {
      // ignore quota errors
    }
  }
  for (const listener of sortListeners) {
    listener();
  }
}

const SORT_BUTTONS: Array<{ key: ProjectSelectSortMode; label: string }> = [
  { key: 'downloads', label: '按下载' },
  { key: 'stars', label: '按 Stars' },
  { key: 'object_type', label: '按对象' },
  { key: 'name', label: '按名称' },
];

export function ProjectSmartSelect({
  projects,
  value,
  onChange,
  valueKey = 'id',
  includeAllOption = true,
  allOptionValue = '',
  allOptionLabel = '全部项目聚合总盘',
  ariaLabel = '选择项目',
  className = '',
}: ProjectSmartSelectProps) {
  const [open, setOpen] = useState(false);
  const [keyword, setKeyword] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const sortMode = useSyncExternalStore(
    subscribeSortMode,
    getClientSortMode,
    getServerSortMode
  );

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setKeyword('');
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        setKeyword('');
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const getOptionValue = (p: ProjectSelectOption) =>
    valueKey === 'slug' ? p.slug : p.id;

  const selectedProject = useMemo(
    () => projects.find((p) => getOptionValue(p) === value) ?? null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projects, value, valueKey]
  );

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.repoUrl ?? '').toLowerCase().includes(q)
    );
  }, [projects, keyword]);

  const flatSorted = useMemo(() => {
    const list = [...filtered];
    list.sort((a, b) => {
      if (sortMode === 'stars') {
        const diff = (b.stars ?? 0) - (a.stars ?? 0);
        if (diff !== 0) return diff;
      } else if (sortMode === 'name') {
        const cmp = a.name.localeCompare(b.name, 'zh-CN');
        if (cmp !== 0) return cmp;
      }
      const dlDiff = (b.totalCumulative ?? 0) - (a.totalCumulative ?? 0);
      if (dlDiff !== 0) return dlDiff;
      const starDiff = (b.stars ?? 0) - (a.stars ?? 0);
      if (starDiff !== 0) return starDiff;
      return a.name.localeCompare(b.name, 'zh-CN');
    });
    return list;
  }, [filtered, sortMode]);

  const groupedByObject = useMemo(() => {
    if (sortMode !== 'object_type') return [];
    return groupProjectsByObjectType(filtered, 'downloads');
  }, [filtered, sortMode]);

  const hasRichStats = projects.some(
    (p) =>
      typeof p.totalCumulative === 'number' ||
      typeof p.stars === 'number' ||
      Boolean(p.primaryObjectType)
  );

  function handleSelect(nextVal: string) {
    onChange(nextVal);
    setOpen(false);
    setKeyword('');
  }

  function renderOptionRow(p: ProjectSelectOption, hideObjectBadge: boolean) {
    const optVal = getOptionValue(p);
    const active = optVal === value;
    const dl = p.totalCumulative ?? 0;
    const stars = p.stars ?? 0;
    return (
      <button
        key={p.id}
        type="button"
        role="option"
        aria-selected={active}
        onClick={() => handleSelect(optVal)}
        className={`w-full px-2.5 py-1.5 rounded-md text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
          active
            ? 'bg-brand-soft text-brand-text font-medium'
            : 'text-[var(--fg)] hover:bg-[var(--surface-muted)]'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {p.isPinned && <Pin className="h-3 w-3 text-brand-text shrink-0" />}
          <span className="truncate">{p.name}</span>
          {!hideObjectBadge && p.primaryObjectType && (
            <span className="text-[10px] px-1.5 py-0.2 rounded border border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] shrink-0">
              {OBJECT_TYPE_LABELS[p.primaryObjectType]}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] text-[var(--fg-muted)]">
          {hasRichStats && (
            <span>
              {formatCompactNumber(dl)}
              {stars > 0 ? ` · ★${formatCompactNumber(stars)}` : ''}
            </span>
          )}
          {active && <Check className="h-3.5 w-3.5 text-brand-text shrink-0" />}
        </div>
      </button>
    );
  }

  return (
    <div ref={containerRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="h-8 w-full min-w-[210px] max-w-full px-2.5 rounded-md text-xs font-medium bg-[var(--bg)] border border-[var(--border)] text-[var(--fg)] hover:border-brand-border flex items-center justify-between gap-2 cursor-pointer transition-colors"
      >
        <span className="flex items-center gap-1.5 min-w-0">
          <Layers className="h-3.5 w-3.5 text-brand-text shrink-0" />
          <span className="truncate">
            {selectedProject
              ? selectedProject.name
              : includeAllOption
                ? `${allOptionLabel} (${projects.length})`
                : '选择项目...'}
          </span>
        </span>

        <span className="flex items-center gap-1.5 shrink-0">
          {selectedProject && hasRichStats && (
            <span className="hidden sm:inline font-mono text-[10px] text-[var(--fg-muted)]">
              {formatCompactNumber(selectedProject.totalCumulative ?? 0)}
              {(selectedProject.stars ?? 0) > 0
                ? ` · ★${formatCompactNumber(selectedProject.stars ?? 0)}`
                : ''}
            </span>
          )}
          <ChevronDown
            className={`h-3.5 w-3.5 text-[var(--fg-muted)] transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        </span>
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="apple-popover absolute left-0 top-[calc(100%+6px)] z-50 w-[340px] max-w-[calc(100vw-24px)] rounded-xl p-2 space-y-2"
        >
          {/* Search + Sort Mode Header */}
          <div className="space-y-1.5 border-b border-[var(--border)] pb-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索项目名、slug 或仓库..."
                autoFocus
                className="w-full h-7 pl-7 pr-2.5 rounded-md text-xs bg-[var(--bg)] border border-[var(--border)] focus:outline-none focus:ring-1 focus:ring-brand-ring"
              />
            </div>

            <div className="flex items-center justify-between gap-1 text-[10px]">
              <span className="text-[var(--fg-muted)] shrink-0">排序：</span>
              <div className="flex flex-wrap items-center gap-1">
                {SORT_BUTTONS.map((btn) => (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setPersistedSortMode(btn.key)}
                    className={`px-1.5 py-0.5 rounded border cursor-pointer transition-colors ${
                      sortMode === btn.key
                        ? 'border-brand-border bg-brand-soft text-brand-text font-medium'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Options List */}
          <div className="max-h-72 overflow-y-auto space-y-1 pr-0.5">
            {includeAllOption && !keyword.trim() && (
              <button
                type="button"
                role="option"
                aria-selected={value === allOptionValue}
                onClick={() => handleSelect(allOptionValue)}
                className={`w-full px-2.5 py-1.5 rounded-md text-left flex items-center justify-between gap-2 text-xs cursor-pointer ${
                  value === allOptionValue
                    ? 'bg-brand-soft text-brand-text font-medium'
                    : 'text-[var(--fg)] hover:bg-[var(--surface-muted)]'
                }`}
              >
                <span className="truncate">
                  {allOptionLabel} ({projects.length})
                </span>
                {value === allOptionValue && (
                  <Check className="h-3.5 w-3.5 text-brand-text shrink-0" />
                )}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="py-5 text-center text-xs text-[var(--fg-muted)]">
                无匹配项目
              </div>
            ) : sortMode === 'object_type' ? (
              groupedByObject.map((group) => (
                <div key={group.objectType} className="pt-1 space-y-0.5">
                  <div className="px-2 py-0.5 text-[10px] font-medium text-[var(--fg-muted)] flex items-center justify-between">
                    <span>{group.label}</span>
                    <span className="font-mono">{group.items.length}</span>
                  </div>
                  {group.items.map((p) => renderOptionRow(p, true))}
                </div>
              ))
            ) : (
              flatSorted.map((p) => renderOptionRow(p, false))
            )}
          </div>

          {hasRichStats && (
            <div className="pt-1 border-t border-[var(--border)] px-1 flex items-center justify-between text-[10px] text-[var(--fg-muted)]">
              <span className="inline-flex items-center gap-1">
                <Star className="h-2.5 w-2.5 text-amber-500" />
                <span>按对象类型 / 下载 / Stars 排序</span>
              </span>
              <span className="font-mono">{filtered.length} 项</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
