'use client';

import React from 'react';
import { Lock } from 'lucide-react';
import { useAdminAuth } from '@/components/providers';

export function AdminAuthGate({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const { authenticated, loading, setLoginModalOpen } = useAdminAuth();

  if (loading) {
    return (
      <div className="py-16 text-center text-xs text-[var(--fg-muted)]">正在检查管理员会话...</div>
    );
  }

  if (!authenticated) {
    return (
      <div className="max-w-md mx-auto mt-12 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-6 text-center space-y-4">
        <div className="h-10 w-10 mx-auto rounded-full bg-[var(--surface-muted)] border border-[var(--border)] flex items-center justify-center">
          <Lock className="h-5 w-5 text-[var(--fg-muted)]" />
        </div>
        <div className="space-y-1">
          <h1 className="text-base font-semibold">{title}</h1>
          <p className="text-xs text-[var(--fg-muted)]">{description}</p>
        </div>
        <button
          type="button"
          onClick={() => setLoginModalOpen(true)}
          className="px-4 py-2 rounded-md text-xs font-medium bg-brand text-brand-fg hover:bg-brand-hover cursor-pointer"
        >
          输入 ADMIN_TOKEN 解锁
        </button>
      </div>
    );
  }

  return <>{children}</>;
}
