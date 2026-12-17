'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAdminAuth } from '@/components/providers';
import type {
  AccountDiscoveryHandles,
  AccountScanDigest,
  GistSyncMeta,
  GitHubAccountProfile,
} from '@/lib/github-oauth';
import { GitHubConnectModal } from './GitHubConnectModal';

export interface GitHubAuthStatusPayload {
  requiresAdmin: boolean;
  connected: boolean;
  profile?: GitHubAccountProfile | null;
  handles?: AccountDiscoveryHandles;
  clientIdConfigured?: boolean;
  clientIdMasked?: string | null;
  clientId?: string;
  clientIdSource?: 'settings' | 'env' | 'none';
  tokenSource?: 'pat' | 'oauth_device' | 'env' | 'none';
  hasGithubToken?: boolean;
  rateLimit?: {
    limit: number;
    remaining: number;
    used: number;
    resetAtMs: number;
    authenticated: boolean;
  } | null;
  gistSync?: GistSyncMeta;
  scanDigest?: AccountScanDigest | null;
}

export type AccountModalTab = 'connect' | 'scanner';

interface GitHubAccountContextValue {
  status: GitHubAuthStatusPayload | null;
  isLoading: boolean;
  modalOpen: boolean;
  activeTab: AccountModalTab;
  setActiveTab: (tab: AccountModalTab) => void;
  openConnectModal: () => void;
  openScannerModal: () => void;
  closeModal: () => void;
  refreshStatus: () => Promise<void>;
  disconnect: () => Promise<void>;
}

const GitHubAccountContext = createContext<GitHubAccountContextValue | null>(null);

export function useGitHubAccount() {
  const ctx = useContext(GitHubAccountContext);
  if (!ctx) {
    throw new Error('useGitHubAccount must be used inside GitHubAccountProvider');
  }
  return ctx;
}

export function GitHubAccountProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { authenticated, desktopMode, loading: authLoading, setLoginModalOpen } = useAdminAuth();

  const [modalOpen, setModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AccountModalTab>('connect');

  const canQuery = !authLoading && (authenticated || desktopMode);

  const statusQuery = useQuery<GitHubAuthStatusPayload>({
    queryKey: ['github-account-status'],
    enabled: canQuery,
    queryFn: async () => {
      const res = await fetch('/api/github/auth/status', { cache: 'no-store' });
      if (!res.ok) {
        return { requiresAdmin: true, connected: false };
      }
      return res.json();
    },
    staleTime: 30_000,
  });

  const refreshStatus = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['github-account-status'] });
    await queryClient.invalidateQueries({ queryKey: ['app-settings'] });
  }, [queryClient]);

  const openConnectModal = useCallback(() => {
    if (!authenticated && !desktopMode) {
      setLoginModalOpen(true);
      return;
    }
    setActiveTab('connect');
    setModalOpen(true);
  }, [authenticated, desktopMode, setLoginModalOpen]);

  const openScannerModal = useCallback(() => {
    if (!authenticated && !desktopMode) {
      setLoginModalOpen(true);
      return;
    }
    setActiveTab('scanner');
    setModalOpen(true);
  }, [authenticated, desktopMode, setLoginModalOpen]);

  const closeModal = useCallback(() => {
    setModalOpen(false);
  }, []);

  const disconnect = useCallback(async () => {
    await fetch('/api/github/auth/logout', { method: 'POST' });
    await refreshStatus();
  }, [refreshStatus]);

  return (
    <GitHubAccountContext.Provider
      value={{
        status: statusQuery.data ?? null,
        isLoading: statusQuery.isLoading,
        modalOpen,
        activeTab,
        setActiveTab,
        openConnectModal,
        openScannerModal,
        closeModal,
        refreshStatus,
        disconnect,
      }}
    >
      {children}
      <GitHubConnectModal
        open={modalOpen}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onClose={closeModal}
      />
    </GitHubAccountContext.Provider>
  );
}
