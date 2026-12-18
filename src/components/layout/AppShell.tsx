'use client';

import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTheme } from 'next-themes';
import {
  CloudUpload,
  Command,
  FolderOpen,
  Lock,
  LogOut,
  Minimize2,
  Monitor,
  Moon,
  Pin,
  Radar,
  Settings,
  Sun,
  Unlock,
  X,
} from 'lucide-react';
import { useAdminAuth } from '@/components/providers';
import { useGitHubAccount } from '@/components/account/GitHubAccountProvider';
import { GitHubIcon } from '@/components/account/GitHubIcon';
import { LiveMonitorWidget } from '@/components/live/LiveMonitorWidget';
import { LivePopupToaster } from '@/components/live/LivePopupToaster';
import { ThemePalettePopover } from '@/components/theme/ThemePalettePopover';
import { BrandLogo } from './BrandLogo';
import { CommandPalette } from './CommandPalette';
import { DeveloperCreditsCard } from './DeveloperCreditsCard';
import { HeaderIconTooltip, NAV_ITEMS, TopNav, isNavItemActive } from './TopNav';

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const {
    authenticated,
    publicDashboard,
    desktopMode,
    loading,
    loginModalOpen,
    setLoginModalOpen,
    login,
    logout,
  } = useAdminAuth();

  const [tokenInput, setTokenInput] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pinnedTop, setPinnedTop] = useState(false);
  const [ghMenuOpen, setGhMenuOpen] = useState(false);
  const ghMenuRef = useRef<HTMLDivElement | null>(null);

  const {
    status: ghStatus,
    openConnectModal,
    openScannerModal,
    disconnect: disconnectGitHub,
  } = useGitHubAccount();

  useEffect(() => {
    if (!ghMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (ghMenuRef.current && !ghMenuRef.current.contains(e.target as Node)) {
        setGhMenuOpen(false);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [ghMenuOpen]);

  useEffect(() => {
    function onGlobalKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    }
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setLoginError(null);
    const res = await login(tokenInput);
    setSubmitting(false);
    if (!res.ok) {
      setLoginError(res.error || '验证失败');
    } else {
      setTokenInput('');
    }
  }

  return (
    <div className="min-h-screen text-[var(--fg)] flex flex-col theme-canvas">
      <header
        className="sticky top-0 z-40 border-b border-[var(--border)] backdrop-blur-md transition-colors duration-200"
        style={{ backgroundColor: 'var(--header-bg)' }}
      >
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center shrink-0">
            <Link href="/" className="flex items-center gap-2.5 shrink-0">
              <BrandLogo className="h-7 w-7 shrink-0 drop-shadow-[0_1px_5px_var(--brand-soft)]" />
              <span className="font-semibold tracking-tight text-sm sm:text-base whitespace-nowrap">
                PulseDeck
              </span>
              <span
                title="PulseDeck v0.4.1 · Authenticity Audit"
                className="hidden sm:inline-flex text-[11px] font-mono px-1.5 py-0.5 rounded border border-[var(--border)] text-[var(--fg-muted)] whitespace-nowrap"
              >
                v0.4.1
              </span>
            </Link>
          </div>

          <div className="hidden lg:flex flex-1 items-center justify-center min-w-0">
            <TopNav pathname={pathname} />
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <LiveMonitorWidget />

            {(authenticated || desktopMode) && (
              <div ref={ghMenuRef} className="relative">
                {ghStatus?.connected && ghStatus.profile ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setGhMenuOpen((prev) => !prev)}
                      title={`GitHub 已连接 @${ghStatus.profile.login}`}
                      className="h-8 inline-flex items-center gap-1.5 px-2 rounded-md text-xs border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {ghStatus.profile.avatarUrl ? (
                        <Image
                          src={ghStatus.profile.avatarUrl}
                          alt={ghStatus.profile.login}
                          width={18}
                          height={18}
                          unoptimized
                          className="h-4.5 w-4.5 rounded-full"
                        />
                      ) : (
                        <GitHubIcon className="h-3.5 w-3.5" />
                      )}
                      <span className="hidden xl:inline font-mono">
                        @{ghStatus.profile.login}
                      </span>
                      {(ghStatus.scanDigest?.newlyDiscoveredCount ?? 0) > 0 && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-amber-500"
                          title={`上次扫描发现 ${ghStatus.scanDigest?.newlyDiscoveredCount} 个新资产`}
                        />
                      )}
                    </button>

                    {ghMenuOpen && (
                      <div className="absolute right-0 mt-1.5 w-56 rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-xl p-1.5 z-50 text-xs">
                        <div className="px-2.5 py-2 border-b border-[var(--border)] mb-1">
                          <div className="font-semibold truncate">
                            {ghStatus.profile.name || ghStatus.profile.login}
                          </div>
                          <div className="text-[11px] font-mono text-[var(--fg-muted)]">
                            @{ghStatus.profile.login}
                            {ghStatus.rateLimit
                              ? ` · 配额 ${ghStatus.rateLimit.remaining}/${ghStatus.rateLimit.limit}`
                              : ''}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setGhMenuOpen(false);
                            openScannerModal();
                          }}
                          className="w-full px-2.5 py-1.5 rounded hover:bg-[var(--surface-muted)] flex items-center gap-2 text-left cursor-pointer"
                        >
                          <Radar className="h-3.5 w-3.5 text-brand-text" />
                          <span>扫描我的项目</span>
                        </button>

                        <Link
                          href="/settings#github-account"
                          onClick={() => setGhMenuOpen(false)}
                          className="w-full px-2.5 py-1.5 rounded hover:bg-[var(--surface-muted)] flex items-center gap-2"
                        >
                          <Settings className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>账号与配额设置</span>
                        </Link>

                        <Link
                          href="/settings#gist-sync"
                          onClick={() => setGhMenuOpen(false)}
                          className="w-full px-2.5 py-1.5 rounded hover:bg-[var(--surface-muted)] flex items-center gap-2"
                        >
                          <CloudUpload className="h-3.5 w-3.5 text-[var(--fg-muted)]" />
                          <span>私有 Gist 配置同步</span>
                        </Link>

                        <button
                          type="button"
                          onClick={() => {
                            setGhMenuOpen(false);
                            void disconnectGitHub();
                          }}
                          className="w-full px-2.5 py-1.5 rounded hover:bg-red-500/10 text-red-500 flex items-center gap-2 text-left mt-1 border-t border-[var(--border)] pt-2 cursor-pointer"
                        >
                          <LogOut className="h-3.5 w-3.5" />
                          <span>断开 GitHub 连接</span>
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <HeaderIconTooltip label="连接 GitHub 账号，一键扫描项目并提升 API 配额">
                    <button
                      type="button"
                      onClick={openConnectModal}
                      className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <GitHubIcon className="h-3.5 w-3.5 shrink-0" />
                      <span className="hidden xl:inline">连接 GitHub</span>
                    </button>
                  </HeaderIconTooltip>
                )}
              </div>
            )}

            <HeaderIconTooltip label="全局搜索与快捷命令 (Ctrl+K)">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="打开全局命令面板 (Ctrl+K)"
                className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] whitespace-nowrap shrink-0 active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out cursor-pointer"
              >
                <Command className="h-3.5 w-3.5 shrink-0" />
                <kbd className="hidden sm:inline font-mono text-[10px] px-1 rounded bg-[var(--bg)] border border-[var(--border)]">
                  ⌘K
                </kbd>
              </button>
            </HeaderIconTooltip>

            {desktopMode ? (
              <>
                <HeaderIconTooltip label="本地桌面版 · SQLite 离线存储">
                  <span className="h-8 w-8 2xl:w-auto 2xl:px-2.5 inline-flex items-center justify-center gap-1.5 rounded-md text-xs font-medium border border-brand-border bg-brand-soft text-brand-text whitespace-nowrap shrink-0">
                    <Monitor className="h-3.5 w-3.5 shrink-0" />
                    <span className="hidden 2xl:inline">本地桌面版</span>
                  </span>
                </HeaderIconTooltip>
                {mounted && typeof window !== 'undefined' && window.pulsedeckDesktop && (
                  <>
                    <HeaderIconTooltip label={pinnedTop ? '取消窗口置顶' : '窗口置顶'}>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await window.pulsedeckDesktop?.toggleAlwaysOnTop();
                          setPinnedTop(Boolean(next));
                        }}
                        className={`h-8 w-8 inline-flex items-center justify-center rounded-md border shrink-0 active:scale-[0.97] transition-[background-color,color,border-color,transform] duration-150 ease-out cursor-pointer ${
                          pinnedTop
                            ? 'border-brand-border bg-brand-soft text-brand-text'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                        }`}
                        aria-label={pinnedTop ? '取消窗口置顶' : '窗口置顶'}
                      >
                        <Pin className="h-3.5 w-3.5" />
                      </button>
                    </HeaderIconTooltip>
                    <HeaderIconTooltip label="切换迷你挂件窗口">
                      <button
                        type="button"
                        onClick={() => void window.pulsedeckDesktop?.toggleMiniMode()}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] shrink-0 active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out cursor-pointer"
                        aria-label="切换迷你挂件窗口"
                      >
                        <Minimize2 className="h-3.5 w-3.5" />
                      </button>
                    </HeaderIconTooltip>
                    <HeaderIconTooltip label="打开本地数据库目录">
                      <button
                        type="button"
                        onClick={() => void window.pulsedeckDesktop?.openDataDir()}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] shrink-0 active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out cursor-pointer"
                        aria-label="打开本地数据库目录"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </HeaderIconTooltip>
                  </>
                )}
              </>
            ) : authenticated ? (
              <HeaderIconTooltip label="点击锁定管理会话">
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 whitespace-nowrap shrink-0 active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out cursor-pointer"
                  aria-label="管理已解锁，点击锁定管理会话"
                >
                  <Unlock className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">管理已解锁</span>
                </button>
              </HeaderIconTooltip>
            ) : (
              <HeaderIconTooltip label="解锁管理权限以增删目标或触发同步">
                <button
                  type="button"
                  onClick={() => setLoginModalOpen(true)}
                  className="h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] whitespace-nowrap shrink-0 active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out cursor-pointer"
                  aria-label="管理解锁"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">管理解锁</span>
                </button>
              </HeaderIconTooltip>
            )}

            <ThemePalettePopover />

            <HeaderIconTooltip
              label={mounted && theme === 'dark' ? '切换浅色主题' : '切换深色主题'}
              align="end"
            >
              <button
                type="button"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label="切换明暗主题"
                className="h-8 w-8 inline-flex items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] shrink-0 active:scale-[0.97] transition-[background-color,color,transform] duration-150 ease-out cursor-pointer"
              >
                {mounted && theme === 'dark' ? (
                  <Sun className="h-4 w-4" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>
            </HeaderIconTooltip>
          </div>
        </div>

        {/* Mobile/Tablet/Mini horizontal scroll nav */}
        <nav
          aria-label="Mobile Navigation"
          className="lg:hidden border-t border-[var(--border)] px-3 py-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {NAV_ITEMS.map((item) => {
            const active = isNavItemActive(pathname, item.href);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`h-8 inline-flex items-center gap-1.5 px-2.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[var(--surface-muted)] text-[var(--fg)] border border-[var(--border)]'
                    : 'text-[var(--fg-muted)] hover:text-[var(--fg)]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-brand-text' : ''
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 mx-auto w-full max-w-[1440px] px-4 sm:px-6 py-5">
        {!loading && !publicDashboard && !authenticated ? (
          <div className="max-w-md mx-auto mt-16 p-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-center space-y-4">
            <div className="h-10 w-10 mx-auto rounded-full bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center">
              <Lock className="h-5 w-5 text-[var(--fg-muted)]" />
            </div>
            <h1 className="text-lg font-semibold">私有监控面板</h1>
            <p className="text-xs text-[var(--fg-muted)] leading-relaxed">
              当前实例配置为私有访问（PUBLIC_DASHBOARD=false），请输入管理员口令以查看数据。
            </p>
            <button
              type="button"
              onClick={() => setLoginModalOpen(true)}
              className="px-4 py-2 rounded-md text-xs font-medium bg-[var(--accent)] text-[var(--accent-fg)] cursor-pointer"
            >
              输入管理口令
            </button>
          </div>
        ) : (
          children
        )}
      </main>

      <DeveloperCreditsCard variant="footer" />

      {loginModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="管理员口令验证"
        >
          <div className="w-full max-w-sm rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Lock className="h-4 w-4 text-brand-text" />
                <span>解锁管理操作</span>
              </h2>
              <button
                type="button"
                onClick={() => setLoginModalOpen(false)}
                className="text-[var(--fg-muted)] hover:text-[var(--fg)] cursor-pointer"
                aria-label="关闭"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--fg-muted)] leading-relaxed">
              请输入环境变量 <code className="font-mono text-[var(--fg)]">ADMIN_TOKEN</code>{' '}
              对应的管理口令，用于新增监控项目、手动触发同步或配置告警规则。
            </p>
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <input
                type="password"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="输入 ADMIN_TOKEN..."
                autoFocus
                className="w-full px-3 py-2 rounded-md text-xs font-mono bg-[var(--bg)] border border-[var(--border)] focus:outline-none focus:ring-1 focus:ring-brand-ring"
              />
              {loginError && <p className="text-xs text-red-500">{loginError}</p>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLoginModalOpen(false)}
                  className="px-3 py-1.5 rounded-md text-xs border border-[var(--border)] text-[var(--fg-muted)] cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting || !tokenInput}
                  className="px-3 py-1.5 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? '验证中...' : '确认解锁'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <LivePopupToaster />
    </div>
  );
}
