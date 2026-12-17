'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Lock,
  Mail,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { GitHubIcon } from '@/components/account/GitHubIcon';
import { DEVELOPER_CREDITS, MIT_LICENSE_TEXT } from '@/lib/developer-credits';

function openExternalUrl(url: string) {
  if (typeof window === 'undefined') return;
  if (window.pulsedeckDesktop?.openExternal) {
    void window.pulsedeckDesktop.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function DeveloperCreditsCard({
  variant = 'card',
}: {
  variant?: 'card' | 'footer';
}) {
  const [copiedField, setCopiedField] = useState<'gmail' | 'qq' | null>(null);
  const [showLicense, setShowLicense] = useState(false);

  async function handleCopy(field: 'gmail' | 'qq', value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // clipboard unavailable
    }
  }

  if (variant === 'footer') {
    return (
      <footer className="border-t border-[var(--border)] bg-[var(--surface)]/70 backdrop-blur-xs">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[var(--fg-muted)]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="font-semibold text-[var(--fg)]">
              {DEVELOPER_CREDITS.productName} v{DEVELOPER_CREDITS.version}
            </span>
            <span>·</span>
            <span className="inline-flex items-center gap-1">
              <UserCheck className="h-3 w-3 text-brand-text" />
              <span>
                原创开发：<strong className="text-[var(--fg)]">{DEVELOPER_CREDITS.authorName}</strong>
              </span>
            </span>
            <a
              href={DEVELOPER_CREDITS.githubUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(e) => {
                if (window.pulsedeckDesktop?.openExternal) {
                  e.preventDefault();
                  openExternalUrl(DEVELOPER_CREDITS.githubUrl);
                }
              }}
              className="inline-flex items-center gap-1 font-mono text-brand-text hover:underline"
            >
              <GitHubIcon className="h-3 w-3" />
              <span>@{DEVELOPER_CREDITS.githubLogin}</span>
            </a>
            <span className="px-1.5 py-0.2 rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-[10px]">
              {DEVELOPER_CREDITS.licenseName}
            </span>
            <span className="font-mono text-[10px]">{DEVELOPER_CREDITS.copyrightNotice}</span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px]">
            <a
              href={`mailto:${DEVELOPER_CREDITS.gmail}`}
              className="hover:text-[var(--fg)] inline-flex items-center gap-1"
              title="发送邮件至开发者 Gmail"
            >
              <Mail className="h-3 w-3" />
              <span>{DEVELOPER_CREDITS.gmail}</span>
            </a>
            <a
              href={`mailto:${DEVELOPER_CREDITS.qqEmail}`}
              className="hover:text-[var(--fg)] inline-flex items-center gap-1"
              title="发送邮件至开发者 QQ 邮箱"
            >
              <Mail className="h-3 w-3" />
              <span>{DEVELOPER_CREDITS.qqEmail}</span>
            </a>
            <Link
              href="/settings#about-author"
              className="text-brand-text hover:underline font-sans text-[11px]"
            >
              知识产权声明
            </Link>
          </div>
        </div>
      </footer>
    );
  }

  return (
    <section
      id="about-author"
      className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3.5 shadow-[var(--card-shadow)] scroll-mt-20"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand-text" />
            <span>开发者信息与开源知识产权</span>
          </h2>
          <span
            className="text-[10px] font-mono px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 inline-flex items-center gap-1"
            title="本板块直接编译固化于程序内部，任何登录账号均不可修改"
          >
            <Lock className="h-2.5 w-2.5" />
            <span>内置只读标识 · 登录后不可改动</span>
          </span>
        </div>

        <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-brand-border bg-brand-soft text-brand-text">
          {DEVELOPER_CREDITS.licenseName}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1">
          <div className="text-[10px] text-[var(--fg-muted)]">原创开发者</div>
          <div className="font-semibold text-sm flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-brand-text shrink-0" />
            <span>{DEVELOPER_CREDITS.authorName}</span>
          </div>
          <div className="text-[10px] font-mono text-[var(--fg-muted)]">
            {DEVELOPER_CREDITS.productName} v{DEVELOPER_CREDITS.version}
          </div>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1">
          <div className="text-[10px] text-[var(--fg-muted)]">作者 GitHub 仓库主页</div>
          <a
            href={DEVELOPER_CREDITS.githubUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              if (window.pulsedeckDesktop?.openExternal) {
                e.preventDefault();
                openExternalUrl(DEVELOPER_CREDITS.githubUrl);
              }
            }}
            className="font-mono font-medium text-brand-text hover:underline inline-flex items-center gap-1.5"
          >
            <GitHubIcon className="h-3.5 w-3.5 shrink-0" />
            <span>@{DEVELOPER_CREDITS.githubLogin}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
          <div className="text-[10px] font-mono text-[var(--fg-muted)] truncate">
            github.com/{DEVELOPER_CREDITS.githubLogin}
          </div>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1">
          <div className="text-[10px] text-[var(--fg-muted)]">开发者 Gmail 邮箱</div>
          <div className="flex items-center justify-between gap-1.5">
            <a
              href={`mailto:${DEVELOPER_CREDITS.gmail}`}
              className="font-mono text-[11px] font-medium hover:text-brand-text truncate"
            >
              {DEVELOPER_CREDITS.gmail}
            </a>
            <button
              type="button"
              onClick={() => void handleCopy('gmail', DEVELOPER_CREDITS.gmail)}
              aria-label="复制 Gmail 邮箱"
              className="p-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] shrink-0 cursor-pointer"
            >
              {copiedField === 'gmail' ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
          <div className="text-[10px] text-[var(--fg-muted)]">国际反馈 / 合作联系</div>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1">
          <div className="text-[10px] text-[var(--fg-muted)]">开发者 QQ 邮箱</div>
          <div className="flex items-center justify-between gap-1.5">
            <a
              href={`mailto:${DEVELOPER_CREDITS.qqEmail}`}
              className="font-mono text-[11px] font-medium hover:text-brand-text truncate"
            >
              {DEVELOPER_CREDITS.qqEmail}
            </a>
            <button
              type="button"
              onClick={() => void handleCopy('qq', DEVELOPER_CREDITS.qqEmail)}
              aria-label="复制 QQ 邮箱"
              className="p-1 rounded border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)] hover:text-[var(--fg)] shrink-0 cursor-pointer"
            >
              {copiedField === 'qq' ? (
                <Check className="h-3 w-3 text-emerald-500" />
              ) : (
                <Copy className="h-3 w-3" />
              )}
            </button>
          </div>
          <div className="text-[10px] text-[var(--fg-muted)]">国内交流 / 问题反馈</div>
        </div>
      </div>

      <div className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
        <div className="space-y-0.5">
          <div className="font-mono font-medium text-[var(--fg)]">
            {DEVELOPER_CREDITS.copyrightNotice} · {DEVELOPER_CREDITS.licenseName}
          </div>
          <p className="text-[var(--fg-muted)] leading-relaxed">
            {DEVELOPER_CREDITS.ipStatement}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowLicense((v) => !v)}
          className="h-7 px-2.5 rounded border border-[var(--border)] bg-[var(--surface)] text-[11px] text-[var(--fg-muted)] hover:text-[var(--fg)] inline-flex items-center gap-1 shrink-0 cursor-pointer"
        >
          {showLicense ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          <span>{showLicense ? '收起 MIT 协议原文' : '查看完整 MIT 开源协议原文'}</span>
        </button>
      </div>

      {showLicense && (
        <pre className="p-3 rounded-md border border-[var(--border)] bg-[var(--bg)] text-[11px] font-mono text-[var(--fg-muted)] whitespace-pre-wrap leading-relaxed">
          {MIT_LICENSE_TEXT}
        </pre>
      )}
    </section>
  );
}
