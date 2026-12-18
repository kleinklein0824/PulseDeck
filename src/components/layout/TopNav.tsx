'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  Award,
  Bell,
  BookOpenCheck,
  Compass,
  Flame,
  GitCompare,
  Layers,
  Radar,
  ScrollText,
  Settings,
  ShieldCheck,
} from 'lucide-react';

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const NAV_GROUPS: NavGroup[] = [
  {
    id: 'analysis',
    label: '分析洞察',
    items: [
      { href: '/', label: '总览大盘', icon: Activity },
      { href: '/insights', label: '增长实验室', icon: Flame },
      { href: '/workbench', label: '智能研判', icon: Radar },
      { href: '/authenticity', label: '真实度审计', icon: ShieldCheck },
      { href: '/explore', label: '生态榜单', icon: Compass },
      { href: '/compare', label: '对比分析', icon: GitCompare },
    ],
  },
  {
    id: 'workspace',
    label: '工作区管理',
    items: [
      { href: '/targets', label: '目标管理', icon: Layers },
      { href: '/logs', label: '采集日志', icon: ScrollText },
      { href: '/alerts', label: '告警通知', icon: Bell },
      { href: '/badges', label: '徽章卡片', icon: Award },
      { href: '/methodology', label: '数据原理', icon: BookOpenCheck },
      { href: '/settings', label: '设置体检', icon: Settings },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

export function isNavItemActive(pathname: string, href: string): boolean {
  return href === '/'
    ? pathname === '/' || pathname.startsWith('/projects/')
    : pathname.startsWith(href);
}

export function TopNav({ pathname }: { pathname: string }) {
  const [hoveredHref, setHoveredHref] = useState<string | null>(null);
  const [isWarm, setIsWarm] = useState(false);
  const [instantOpen, setInstantOpen] = useState(false);

  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const coolTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function clearOpenTimer() {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }

  function clearCoolTimer() {
    if (coolTimerRef.current) {
      clearTimeout(coolTimerRef.current);
      coolTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => {
      clearOpenTimer();
      clearCoolTimer();
    };
  }, []);

  function handleNavMouseLeave() {
    clearOpenTimer();
    setHoveredHref(null);
    clearCoolTimer();
    coolTimerRef.current = setTimeout(() => {
      setIsWarm(false);
    }, 320);
  }

  function handleNavMouseEnter() {
    clearCoolTimer();
  }

  function handleItemEnter(href: string) {
    clearCoolTimer();
    clearOpenTimer();
    if (isWarm) {
      setInstantOpen(true);
      setHoveredHref(href);
      return;
    }
    setInstantOpen(false);
    openTimerRef.current = setTimeout(() => {
      setHoveredHref(href);
      setIsWarm(true);
    }, 110);
  }

  function handleItemLeave() {
    clearOpenTimer();
    setHoveredHref(null);
  }

  function handleItemFocus(href: string) {
    clearCoolTimer();
    clearOpenTimer();
    setInstantOpen(true);
    setHoveredHref(href);
    setIsWarm(true);
  }

  function handleItemBlur() {
    clearOpenTimer();
    setHoveredHref(null);
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      clearOpenTimer();
      setHoveredHref(null);
    }
  }

  return (
    <nav
      aria-label="Main Navigation"
      onMouseEnter={handleNavMouseEnter}
      onMouseLeave={handleNavMouseLeave}
      onKeyDown={handleKeyDown}
      className="hidden lg:flex items-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/75 dark:bg-[var(--surface)]/90 p-1"
    >
      {NAV_GROUPS.map((group, groupIndex) => (
        <React.Fragment key={group.id}>
          {groupIndex > 0 && (
            <span
              aria-hidden="true"
              className="mx-1 h-4 w-px bg-[var(--border)] shrink-0"
            />
          )}
          <div className="flex items-center gap-0.5" role="group" aria-label={group.label}>
            {group.items.map((item) => {
              const active = isNavItemActive(pathname, item.href);
              const Icon = item.icon;
              const tooltipOpen = !active && hoveredHref === item.href;

              return (
                <div key={item.href} className="relative flex items-center">
                  <Link
                    href={item.href}
                    aria-label={item.label}
                    aria-current={active ? 'page' : undefined}
                    onMouseEnter={() => {
                      if (!active) handleItemEnter(item.href);
                    }}
                    onMouseLeave={() => {
                      if (!active) handleItemLeave();
                    }}
                    onFocus={() => {
                      if (!active) handleItemFocus(item.href);
                    }}
                    onBlur={handleItemBlur}
                    onClick={() => {
                      clearOpenTimer();
                      setHoveredHref(null);
                    }}
                    className={
                      active
                        ? 'h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 bg-[var(--surface)] dark:bg-[var(--surface-muted)] text-[var(--fg)] border border-[var(--border)] dark:border-zinc-700/80 shadow-[0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-none active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring'
                        : 'h-8 w-8 inline-flex items-center justify-center rounded-md shrink-0 text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)]/80 dark:hover:bg-zinc-800/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out'
                    }
                  >
                    <Icon
                      className={
                        active
                          ? 'h-3.5 w-3.5 text-brand-text shrink-0'
                          : 'h-[15px] w-[15px] shrink-0'
                      }
                    />
                    {active && <span>{item.label}</span>}
                  </Link>

                  {!active && (
                    <span
                      role="tooltip"
                      data-open={tooltipOpen ? 'true' : 'false'}
                      data-instant={instantOpen ? 'true' : 'false'}
                      className="nav-tooltip absolute left-1/2 top-[calc(100%+9px)] z-50 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-950 shadow-md select-none"
                    >
                      <span
                        aria-hidden="true"
                        className="absolute -top-[3px] left-1/2 -translate-x-1/2 h-1.5 w-1.5 rotate-45 bg-zinc-900 dark:bg-zinc-100"
                      />
                      <span className="relative">{item.label}</span>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </React.Fragment>
      ))}
    </nav>
  );
}

export function HeaderIconTooltip({
  label,
  align = 'center',
  children,
}: {
  label: string;
  align?: 'center' | 'end';
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  function showWithDelay() {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setOpen(true), 120);
  }

  function showImmediate() {
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(true);
  }

  function hide() {
    if (timerRef.current) clearTimeout(timerRef.current);
    setOpen(false);
  }

  const isEnd = align === 'end';

  return (
    <div
      className="relative inline-flex items-center"
      onMouseEnter={showWithDelay}
      onMouseLeave={hide}
      onFocus={showImmediate}
      onBlur={hide}
    >
      {children}
      <span
        role="tooltip"
        data-open={open ? 'true' : 'false'}
        className={`${
          isEnd ? 'nav-tooltip-end' : 'nav-tooltip left-1/2'
        } absolute top-[calc(100%+9px)] z-50 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap bg-zinc-900 text-zinc-50 dark:bg-zinc-100 dark:text-zinc-950 shadow-md select-none`}
      >
        <span
          aria-hidden="true"
          className={`absolute -top-[3px] h-1.5 w-1.5 rotate-45 bg-zinc-900 dark:bg-zinc-100 ${
            isEnd ? 'right-3' : 'left-1/2 -translate-x-1/2'
          }`}
        />
        <span className="relative">{label}</span>
      </span>
    </div>
  );
}
