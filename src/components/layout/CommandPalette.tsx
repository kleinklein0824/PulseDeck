'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Award,
  Bell,
  BellRing,
  BookOpenCheck,
  Compass,
  FileText,
  Flame,
  FolderOpen,
  GitCompare,
  Layers,
  Moon,
  Palette,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { parseMultiSourceInput } from '@/collectors/url-parser';
import { useAdminAuth } from '@/components/providers';
import { useLiveMonitor } from '@/components/live/LiveMonitorProvider';
import { useThemePalette } from '@/components/theme/ThemePaletteProvider';
import { SmartDiscoveryModal } from '@/components/targets/SmartDiscoveryModal';
import { formatCompactNumber } from '@/lib/format';
import { THEME_PRESETS } from '@/lib/theme-palette';

interface ProjectBrief {
  id: string;
  slug: string;
  name: string;
  totalCumulative: number;
}

interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  run: () => void | Promise<void>;
}

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [discoverQuery, setDiscoverQuery] = useState<string | null>(null);

  return (
    <>
      {open && (
        <CommandPaletteInner
          onClose={onClose}
          onLaunchDiscovery={(q) => {
            onClose();
            setDiscoverQuery(q);
          }}
        />
      )}
      <SmartDiscoveryModal
        open={discoverQuery !== null}
        initialQuery={discoverQuery ?? ''}
        onClose={() => setDiscoverQuery(null)}
        onCreated={async () => {
          setDiscoverQuery(null);
        }}
      />
    </>
  );
}

function CommandPaletteInner({
  onClose,
  onLaunchDiscovery,
}: {
  onClose: () => void;
  onLaunchDiscovery: (query: string) => void;
}) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { selectPreset } = useThemePalette();
  const { authenticated, desktopMode, setLoginModalOpen } = useAdminAuth();
  const { isPaused, triggerNow, togglePause, previewPopup } = useLiveMonitor();

  const [search, setSearch] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  const projQuery = useQuery<{ projects: ProjectBrief[] }>({
    queryKey: ['cmd-projects'],
    queryFn: async () => {
      const res = await fetch('/api/projects');
      if (!res.ok) return { projects: [] };
      return res.json();
    },
  });

  const parsedInput = useMemo(() => parseMultiSourceInput(search), [search]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];
    const trimmed = search.trim();

    if (trimmed && parsedInput.chips.length > 0) {
      list.push({
        id: 'action-discover-input',
        group: '快速接入',
        label: `一键识别并接入: ${trimmed}`,
        hint: parsedInput.chips.map((c) => c.label).slice(0, 2).join(' · '),
        icon: Sparkles,
        run: () => {
          if (!authenticated) {
            onClose();
            setLoginModalOpen(true);
            return;
          }
          onLaunchDiscovery(trimmed);
        },
      });
    }

    const pages: Array<{ href: string; label: string; hint: string; icon: CommandItem['icon'] }> = [
      { href: '/', label: '总览大盘', hint: 'Overview', icon: Activity },
      { href: '/insights', label: '增长实验室', hint: '热力图 · 雷达 · 周报 · 事件归因', icon: Flame },
      { href: '/workbench', label: '智能研判工作台', hint: '异动侦测 · What-If 沙盘 · 渠道情报', icon: Radar },
      { href: '/authenticity', label: '真实度审计与去噪净量', hint: '去底噪 · 发版削峰 · 自测扣减 · Traffic 独立人数', icon: ShieldCheck },
      { href: '/explore', label: 'dsh-market 生态榜单', hint: '竞品雷达', icon: Compass },
      { href: '/compare', label: '多目标对比分析', hint: 'Compare', icon: GitCompare },
      { href: '/targets', label: '项目管理与目标配置', hint: 'Targets', icon: Layers },
      { href: '/badges', label: 'README 徽章与战报卡片', hint: 'Badges & Card', icon: Award },
      { href: '/alerts', label: '告警与里程碑规则', hint: 'Alerts', icon: Bell },
      { href: '/logs', label: '采集任务审计日志', hint: 'Sync Logs', icon: ScrollText },
      { href: '/methodology', label: '数据获取原理与可靠性说明', hint: '直连/VPN · 算法 · 精度', icon: BookOpenCheck },
      { href: '/settings', label: '设置与数据体检中心', hint: '配色 · GitHub Token & 对账', icon: Settings },
    ];

    for (const p of pages) {
      list.push({
        id: `nav:${p.href}`,
        group: '页面导航',
        label: p.label,
        hint: p.hint,
        icon: p.icon,
        run: () => {
          router.push(p.href);
          onClose();
        },
      });
    }

    for (const proj of projQuery.data?.projects ?? []) {
      list.push({
        id: `proj:${proj.id}`,
        group: '已监控项目',
        label: proj.name,
        hint: `/${proj.slug} · ${formatCompactNumber(proj.totalCumulative)} 下载`,
        icon: Layers,
        run: () => {
          router.push(`/projects/${encodeURIComponent(proj.slug)}`);
          onClose();
        },
      });
    }

    list.push({
      id: 'act:sync',
      group: '快捷操作',
      label: '立即刷新并弹出实时数据战报',
      hint: 'Sync all & show live summary popup',
      icon: RefreshCw,
      run: async () => {
        if (!authenticated) {
          onClose();
          setLoginModalOpen(true);
          return;
        }
        onClose();
        await triggerNow(true);
      },
    });

    list.push({
      id: 'act:live-pause',
      group: '快捷操作',
      label: isPaused ? '恢复实时轮询监控' : '暂停实时轮询监控',
      hint: isPaused ? 'Resume live polling' : 'Pause live polling',
      icon: isPaused ? Play : Pause,
      run: async () => {
        await togglePause();
        onClose();
      },
    });

    list.push({
      id: 'act:preview-popup',
      group: '快捷操作',
      label: '预览桌面增长战报弹窗',
      hint: 'Test floating popup notification',
      icon: BellRing,
      run: async () => {
        onClose();
        await previewPopup();
      },
    });

    list.push({
      id: 'act:digest',
      group: '快捷操作',
      label: '复制本周 Markdown 增长复盘简报',
      hint: 'Copy 7d digest',
      icon: FileText,
      run: async () => {
        const res = await fetch('/api/digest?period=7d');
        if (res.ok) {
          const json = (await res.json()) as { markdown: string };
          await navigator.clipboard.writeText(json.markdown);
          setFeedback('已复制本周 Markdown 简报到剪贴板');
          setTimeout(onClose, 700);
        }
      },
    });

    list.push({
      id: 'act:theme',
      group: '快捷操作',
      label: theme === 'dark' ? '切换为浅色主题 (Light)' : '切换为深色主题 (Dark)',
      hint: 'Toggle theme',
      icon: theme === 'dark' ? Sun : Moon,
      run: () => {
        setTheme(theme === 'dark' ? 'light' : 'dark');
        onClose();
      },
    });

    for (const preset of THEME_PRESETS.slice(0, 6)) {
      list.push({
        id: `palette:${preset.id}`,
        group: '主题配色',
        label: `切换主题色：${preset.name}`,
        hint: preset.englishName,
        icon: Palette,
        run: () => {
          selectPreset(preset.id);
          onClose();
        },
      });
    }

    if (desktopMode && typeof window !== 'undefined' && window.pulsedeckDesktop) {
      list.push({
        id: 'act:datadir',
        group: '桌面端',
        label: '在资源管理器中打开本地数据目录',
        hint: '%APPDATA%\\PulseDeck\\data',
        icon: FolderOpen,
        run: async () => {
          await window.pulsedeckDesktop?.openDataDir();
          onClose();
        },
      });
    }

    return list;
  }, [
    search,
    parsedInput.chips,
    projQuery.data,
    authenticated,
    desktopMode,
    theme,
    setTheme,
    selectPreset,
    router,
    onClose,
    onLaunchDiscovery,
    setLoginModalOpen,
    isPaused,
    triggerNow,
    togglePause,
    previewPopup,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.id === 'action-discover-input' ||
        i.label.toLowerCase().includes(q) ||
        (i.hint?.toLowerCase().includes(q) ?? false) ||
        i.group.toLowerCase().includes(q)
    );
  }, [items, search]);

  const clampedIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[clampedIndex]) {
      e.preventDefault();
      void filtered[clampedIndex].run();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-start justify-center pt-[12vh] p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="全局命令面板"
    >
      <div
        className="w-full max-w-xl rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 px-3.5 h-12 border-b border-[var(--border)]">
          <Search className="h-4 w-4 text-[var(--fg-muted)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="搜索页面、项目，或直接粘贴 GitHub/npm 链接接入..."
            className="flex-1 bg-transparent text-xs sm:text-sm focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
            aria-label="关闭命令面板"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {feedback && (
          <div className="px-3.5 py-2 text-xs font-mono text-brand-text bg-brand-soft border-b border-brand-border">
            {feedback}
          </div>
        )}

        <div className="max-h-[56vh] overflow-y-auto p-1.5 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--fg-muted)]">
              无匹配命令
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const active = idx === clampedIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => void item.run()}
                  className={`w-full px-3 py-2 rounded-md flex items-center justify-between gap-3 text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-brand-soft text-[var(--fg)]'
                      : 'text-[var(--fg-muted)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${
                        active ? 'text-brand-text' : 'text-[var(--fg-muted)]'
                      }`}
                    />
                    <span className="font-medium truncate">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {item.hint && (
                      <span className="text-[11px] font-mono text-[var(--fg-muted)] hidden sm:inline truncate max-w-[200px]">
                        {item.hint}
                      </span>
                    )}
                    <span className="px-1.5 py-0.5 rounded border border-[var(--border)] text-[10px] font-mono">
                      {item.group}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-3.5 py-2 border-t border-[var(--border)] bg-[var(--bg)]/60 flex items-center justify-between text-[10px] font-mono text-[var(--fg-muted)]">
          <span>↑↓ 选择 · Enter 执行 · Esc 关闭</span>
          <span>Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  );
}
