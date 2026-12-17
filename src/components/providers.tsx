'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { ThemeProvider } from 'next-themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LiveMonitorProvider } from '@/components/live/LiveMonitorProvider';
import { GitHubAccountProvider } from '@/components/account/GitHubAccountProvider';
import { ThemePaletteProvider } from '@/components/theme/ThemePaletteProvider';

interface AuthContextValue {
  authenticated: boolean;
  publicDashboard: boolean;
  desktopMode: boolean;
  loading: boolean;
  loginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;
  refreshSession: () => Promise<void>;
  login: (token: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAdminAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside Providers');
  return ctx;
}

function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [authenticated, setAuthenticated] = useState(false);
  const [publicDashboard, setPublicDashboard] = useState(true);
  const [desktopMode, setDesktopMode] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as {
          authenticated: boolean;
          publicDashboard: boolean;
          desktopMode?: boolean;
        };
        setAuthenticated(data.authenticated);
        setPublicDashboard(data.publicDashboard);
        setDesktopMode(Boolean(data.desktopMode));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  const login = useCallback(async (token: string) => {
    const res = await fetch('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      return { ok: false, error: data.error || '口令校验失败' };
    }
    setAuthenticated(true);
    setLoginModalOpen(false);
    return { ok: true };
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/auth/session', { method: 'DELETE' });
    setAuthenticated(false);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authenticated,
        publicDashboard,
        desktopMode,
        loading,
        loginModalOpen,
        setLoginModalOpen,
        refreshSession,
        login,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60_000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem>
      <ThemePaletteProvider>
        <QueryClientProvider client={queryClient}>
          <AdminAuthProvider>
            <GitHubAccountProvider>
              <LiveMonitorProvider>{children}</LiveMonitorProvider>
            </GitHubAccountProvider>
          </AdminAuthProvider>
        </QueryClientProvider>
      </ThemePaletteProvider>
    </ThemeProvider>
  );
}
