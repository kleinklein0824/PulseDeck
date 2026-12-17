'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import { useTheme } from 'next-themes';
import {
  applyThemeTokensToDocument,
  DEFAULT_THEME_PALETTE_STATE,
  getThemePreset,
  LEGACY_THEME_STORAGE_KEY,
  normalizeHex,
  parseThemePalette,
  resolveThemeTokens,
  serializeThemePalette,
  THEME_STORAGE_KEY,
  type ResolvedThemeTokens,
  type SurfaceTintMode,
  type ThemePaletteState,
  type ThemePreset,
  type ThemePresetId,
} from '@/lib/theme-palette';

interface ThemePaletteContextValue {
  state: ThemePaletteState;
  tokens: ResolvedThemeTokens;
  isDark: boolean;
  activePreset: ThemePreset | null;
  selectPreset: (presetId: ThemePresetId) => void;
  setCustomHex: (hex: string) => void;
  setSurfaceTint: (tint: SurfaceTintMode) => void;
  resetDefault: () => void;
}

const ThemePaletteContext = createContext<ThemePaletteContextValue | null>(null);

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined = undefined;
let cachedState: ThemePaletteState = DEFAULT_THEME_PALETTE_STATE;

function emitStoreChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribePalette(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      cachedRaw = undefined;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getClientPaletteSnapshot(): ThemePaletteState {
  if (typeof window === 'undefined') {
    return DEFAULT_THEME_PALETTE_STATE;
  }
  const v2Raw = window.localStorage.getItem(THEME_STORAGE_KEY);
  const legacyRaw = v2Raw === null ? window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY) : null;
  const raw = v2Raw ?? (legacyRaw ? `legacy:${legacyRaw}` : null);
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    if (v2Raw !== null) {
      cachedState = parseThemePalette(v2Raw);
    } else if (legacyRaw !== null) {
      const parsedLegacy = parseThemePalette(legacyRaw);
      cachedState = { ...parsedLegacy, surfaceTint: 'tinted' };
    } else {
      cachedState = { ...DEFAULT_THEME_PALETTE_STATE };
    }
  }
  return cachedState;
}

function getServerPaletteSnapshot(): ThemePaletteState {
  return DEFAULT_THEME_PALETTE_STATE;
}

function writePaletteState(next: ThemePaletteState) {
  const serialized = serializeThemePalette(next);
  cachedRaw = serialized;
  cachedState = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, serialized);
    } catch {
      // ignore quota errors
    }
  }
  emitStoreChange();

  // Best-effort persistence into SQLite app_settings when admin session is unlocked
  if (typeof fetch === 'function') {
    void fetch('/api/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ themePalette: serialized }),
    }).catch(() => {});
  }
}

export function useThemePalette(): ThemePaletteContextValue {
  const ctx = useContext(ThemePaletteContext);
  if (!ctx) {
    throw new Error('useThemePalette must be used inside ThemePaletteProvider');
  }
  return ctx;
}

export function ThemePaletteProvider({ children }: { children: React.ReactNode }) {
  const { resolvedTheme } = useTheme();
  const state = useSyncExternalStore(
    subscribePalette,
    getClientPaletteSnapshot,
    getServerPaletteSnapshot
  );

  const isDark = resolvedTheme !== 'light';

  const tokens = useMemo(
    () => resolveThemeTokens(state, isDark),
    [state, isDark]
  );

  useEffect(() => {
    applyThemeTokensToDocument(tokens);
  }, [tokens]);

  const selectPreset = useCallback((presetId: ThemePresetId) => {
    const cur = getClientPaletteSnapshot();
    writePaletteState({
      ...cur,
      mode: 'preset',
      presetId,
    });
  }, []);

  const setCustomHex = useCallback((rawHex: string) => {
    const norm = normalizeHex(rawHex);
    if (!norm) return;
    const cur = getClientPaletteSnapshot();
    const recent = [
      norm,
      ...cur.recentColors.filter((c) => c.toUpperCase() !== norm),
    ].slice(0, 6);
    writePaletteState({
      ...cur,
      mode: 'custom',
      customHex: norm,
      recentColors: recent,
    });
  }, []);

  const setSurfaceTint = useCallback((surfaceTint: SurfaceTintMode) => {
    const cur = getClientPaletteSnapshot();
    writePaletteState({
      ...cur,
      surfaceTint,
    });
  }, []);

  const resetDefault = useCallback(() => {
    writePaletteState({ ...DEFAULT_THEME_PALETTE_STATE });
  }, []);

  const activePreset = useMemo(
    () => (state.mode === 'preset' ? getThemePreset(state.presetId) : null),
    [state.mode, state.presetId]
  );

  const value = useMemo<ThemePaletteContextValue>(
    () => ({
      state,
      tokens,
      isDark,
      activePreset,
      selectPreset,
      setCustomHex,
      setSurfaceTint,
      resetDefault,
    }),
    [state, tokens, isDark, activePreset, selectPreset, setCustomHex, setSurfaceTint, resetDefault]
  );

  return (
    <ThemePaletteContext.Provider value={value}>
      {children}
    </ThemePaletteContext.Provider>
  );
}
