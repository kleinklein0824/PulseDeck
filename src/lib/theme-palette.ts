export type SurfaceTintMode = 'neutral' | 'tinted' | 'vibrant';

export type ThemePresetId =
  | 'pulse-emerald'
  | 'apple-blue'
  | 'google-blue'
  | 'apple-indigo'
  | 'google-violet'
  | 'apple-coral'
  | 'apple-amber'
  | 'apple-graphite';

export interface ThemePreset {
  id: ThemePresetId;
  name: string;
  englishName: string;
  subtitle: string;
  inspiration: 'Apple' | 'Google' | 'PulseDeck';
  lightHex: string;
  darkHex: string;
  secondaryHex: string;
}

export interface ThemePaletteState {
  mode: 'preset' | 'custom';
  presetId: ThemePresetId;
  customHex: string;
  surfaceTint: SurfaceTintMode;
  recentColors: string[];
}

export interface ResolvedThemeTokens {
  brand: string;
  brandHover: string;
  brandFg: '#FFFFFF' | '#09090B';
  brandText: string;
  brandSoft: string;
  brandBorder: string;
  brandRing: string;
  brandSecondary: string;
  bg: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  fg: string;
  fgMuted: string;
  headerBg: string;
  bgGlow: string;
  cardShadow: string;
  heatmapColors: [string, string, string, string];
  contrastRatio: number;
  wcagLevel: 'AAA' | 'AA' | 'AA Large';
  activeHex: string;
}

export const THEME_STORAGE_KEY = 'pulsedeck_theme_palette_v2';
export const LEGACY_THEME_STORAGE_KEY = 'pulsedeck_theme_palette_v1';

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'pulse-emerald',
    name: '脉冲翠绿',
    englishName: 'Pulse Emerald',
    subtitle: 'PulseDeck 原生脉冲绿 · 高识别数据张力',
    inspiration: 'PulseDeck',
    lightHex: '#059669',
    darkHex: '#10B981',
    secondaryHex: '#2DD4BF',
  },
  {
    id: 'apple-blue',
    name: '苹果系统蓝',
    englishName: 'Apple System Blue',
    subtitle: 'macOS / iOS 经典系统蓝 · 清澈冷静',
    inspiration: 'Apple',
    lightHex: '#007AFF',
    darkHex: '#0A84FF',
    secondaryHex: '#5AC8FA',
  },
  {
    id: 'google-blue',
    name: '谷歌现代蓝',
    englishName: 'Google Material Blue',
    subtitle: 'Material Design 3 现代蓝 · 理性明快',
    inspiration: 'Google',
    lightHex: '#1A73E8',
    darkHex: '#8AB4F8',
    secondaryHex: '#34A853',
  },
  {
    id: 'apple-indigo',
    name: '苹果钛靛蓝',
    englishName: 'Apple Pro Indigo',
    subtitle: 'Pro Studio 钛金属靛 · 沉稳专业质感',
    inspiration: 'Apple',
    lightHex: '#5856D6',
    darkHex: '#7D7AFF',
    secondaryHex: '#AF52DE',
  },
  {
    id: 'google-violet',
    name: '谷歌星云紫',
    englishName: 'Google Material Violet',
    subtitle: 'Material You 动态星云紫 · 柔和优雅',
    inspiration: 'Google',
    lightHex: '#6750A4',
    darkHex: '#D0BCFF',
    secondaryHex: '#4285F4',
  },
  {
    id: 'apple-coral',
    name: '苹果星光珊瑚',
    englishName: 'Apple Watch Coral',
    subtitle: 'Apple Health 活力珊瑚红 · 醒目聚焦',
    inspiration: 'Apple',
    lightHex: '#D92D55',
    darkHex: '#FF4F79',
    secondaryHex: '#FF9F0A',
  },
  {
    id: 'apple-amber',
    name: '苹果暖金琥珀',
    englishName: 'Apple Sonoma Amber',
    subtitle: 'Sonoma 暖调琥珀金 · 温润醒目',
    inspiration: 'Apple',
    lightHex: '#D97706',
    darkHex: '#F59E0B',
    secondaryHex: '#FB923C',
  },
  {
    id: 'apple-graphite',
    name: '苹果深空灰',
    englishName: 'Apple Graphite Pro',
    subtitle: 'Pro 极简中性灰 · 零干扰纯数据主义',
    inspiration: 'Apple',
    lightHex: '#1D1D1F',
    darkHex: '#E5E5EA',
    secondaryHex: '#8E8E93',
  },
];

export const DEFAULT_THEME_PALETTE_STATE: ThemePaletteState = {
  mode: 'preset',
  presetId: 'pulse-emerald',
  customHex: '#007AFF',
  surfaceTint: 'tinted',
  recentColors: ['#007AFF', '#1A73E8', '#5856D6', '#D92D55'],
};

const PRESET_MAP = new Map<ThemePresetId, ThemePreset>(
  THEME_PRESETS.map((p) => [p.id, p])
);

export function isValidPresetId(raw: unknown): raw is ThemePresetId {
  return typeof raw === 'string' && PRESET_MAP.has(raw as ThemePresetId);
}

export function getThemePreset(id: ThemePresetId): ThemePreset {
  return PRESET_MAP.get(id) ?? THEME_PRESETS[0];
}

export function normalizeHex(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  let cleaned = raw.trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{3}$/.test(cleaned)) {
    cleaned = cleaned
      .split('')
      .map((c) => c + c)
      .join('');
  }
  if (!/^[0-9A-F]{6}$/.test(cleaned)) {
    return null;
  }
  return `#${cleaned}`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex) ?? '#007AFF';
  const num = parseInt(norm.slice(1), 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  const l = (max + min) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  return { h, s: s * 100, l: l * 100 };
}

export function hslToRgb(
  h: number,
  s: number,
  l: number
): { r: number; g: number; b: number } {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const ln = Math.max(0, Math.min(100, l)) / 100;

  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;

  let rp = 0;
  let gp = 0;
  let bp = 0;

  if (hn < 60) {
    rp = c;
    gp = x;
  } else if (hn < 120) {
    rp = x;
    gp = c;
  } else if (hn < 180) {
    gp = c;
    bp = x;
  } else if (hn < 240) {
    gp = x;
    bp = c;
  } else if (hn < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }

  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

export function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const { r, g, b } = hexToRgb(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

export function hsvToHex(h: number, s: number, v: number): string {
  const hn = ((h % 360) + 360) % 360;
  const sn = Math.max(0, Math.min(100, s)) / 100;
  const vn = Math.max(0, Math.min(100, v)) / 100;

  const c = vn * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = vn - c;

  let rp = 0;
  let gp = 0;
  let bp = 0;

  if (hn < 60) {
    rp = c;
    gp = x;
  } else if (hn < 120) {
    rp = x;
    gp = c;
  } else if (hn < 180) {
    gp = c;
    bp = x;
  } else if (hn < 240) {
    gp = x;
    bp = c;
  } else if (hn < 300) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }

  return rgbToHex((rp + m) * 255, (gp + m) * 255, (bp + m) * 255);
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const cn = c / 255;
    return cn <= 0.03928 ? cn / 12.92 : Math.pow((cn + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function pickReadableForeground(bgHex: string): '#FFFFFF' | '#09090B' {
  const whiteContrast = getContrastRatio(bgHex, '#FFFFFF');
  const darkContrast = getContrastRatio(bgHex, '#09090B');
  return darkContrast > whiteContrast ? '#09090B' : '#FFFFFF';
}

function hslToHex(h: number, s: number, l: number): string {
  const { r, g, b } = hslToRgb(h, s, l);
  return rgbToHex(r, g, b);
}

export function resolveThemeTokens(
  state: ThemePaletteState,
  isDark: boolean
): ResolvedThemeTokens {
  const preset = getThemePreset(state.presetId);
  const customClean = normalizeHex(state.customHex) ?? '#007AFF';

  const brand =
    state.mode === 'custom'
      ? customClean
      : isDark
        ? preset.darkHex
        : preset.lightHex;

  const { r, g, b } = hexToRgb(brand);
  const hsl = rgbToHsl(r, g, b);
  const isNeutralBrand = hsl.s < 8;

  const brandSecondary =
    state.mode === 'custom'
      ? isNeutralBrand
        ? isDark
          ? '#A1A1AA'
          : '#52525B'
        : hslToHex(
            (hsl.h + 28) % 360,
            Math.max(45, Math.min(88, hsl.s)),
            isDark ? 64 : 46
          )
      : preset.secondaryHex;

  const brandHover = isDark
    ? hslToHex(hsl.h, hsl.s, hsl.l > 75 ? hsl.l - 8 : Math.min(92, hsl.l + 6))
    : hslToHex(hsl.h, hsl.s, hsl.l < 20 ? hsl.l + 10 : Math.max(12, hsl.l - 6));

  const brandFg = pickReadableForeground(brand);

  // Ensure text label using brand color maintains comfortable readability on surface
  let brandText: string;
  if (isNeutralBrand) {
    brandText = isDark ? '#F4F4F5' : '#18181B';
  } else if (isDark) {
    const safeL = Math.max(62, Math.min(84, hsl.l));
    brandText = hslToHex(hsl.h, Math.max(45, hsl.s), safeL);
  } else {
    const safeL = Math.min(42, Math.max(24, hsl.l));
    brandText = hslToHex(hsl.h, Math.max(55, hsl.s), safeL);
  }

  const brandSoft = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.14 : 0.1})`;
  const brandBorder = `rgba(${r}, ${g}, ${b}, ${isDark ? 0.36 : 0.32})`;
  const brandRing = `rgba(${r}, ${g}, ${b}, 0.45)`;

  const secRgb = hexToRgb(brandSecondary);

  let bg: string;
  let surface: string;
  let surfaceMuted: string;
  let border: string;
  let fg: string;
  let fgMuted: string;
  let headerBg: string;
  let bgGlow: string;
  let cardShadow: string;

  if (state.surfaceTint === 'neutral') {
    if (isDark) {
      bg = '#09090B';
      surface = '#111113';
      surfaceMuted = '#18181B';
      border = '#27272A';
      fg = '#FAFAFA';
      fgMuted = '#A1A1AA';
      headerBg = 'rgba(9, 9, 11, 0.84)';
      bgGlow = 'none';
      cardShadow = 'none';
    } else {
      bg = '#FAFAFA';
      surface = '#FFFFFF';
      surfaceMuted = '#F4F4F5';
      border = '#E4E4E7';
      fg = '#09090B';
      fgMuted = '#52525B';
      headerBg = 'rgba(250, 250, 250, 0.86)';
      bgGlow = 'none';
      cardShadow = '0 1px 2px rgba(0, 0, 0, 0.04)';
    }
  } else if (isNeutralBrand) {
    if (isDark) {
      bg = '#0B0D11';
      surface = '#13161C';
      surfaceMuted = '#1B1F28';
      border = '#2A303D';
      fg = '#F4F6FA';
      fgMuted = '#9CA4B5';
      headerBg = 'rgba(19, 22, 28, 0.80)';
      bgGlow =
        'radial-gradient(ellipse 80% 55% at 50% -12%, rgba(229, 229, 234, 0.09), transparent 68%)';
      cardShadow =
        '0 1px 0 rgba(255, 255, 255, 0.04) inset, 0 12px 30px -18px rgba(0, 0, 0, 0.58)';
    } else {
      bg = '#EFF2F6';
      surface = '#FAFBFD';
      surfaceMuted = '#E5E9F0';
      border = '#D3DAE4';
      fg = '#111827';
      fgMuted = '#4B5563';
      headerBg = 'rgba(250, 251, 253, 0.82)';
      bgGlow =
        'radial-gradient(ellipse 85% 50% at 50% -10%, rgba(100, 116, 139, 0.14), transparent 68%)';
      cardShadow =
        '0 1px 2px rgba(15, 23, 42, 0.06), 0 10px 26px -18px rgba(15, 23, 42, 0.12)';
    }
  } else {
    const vBoost = state.surfaceTint === 'vibrant';
    if (isDark) {
      bg = hslToHex(hsl.h, vBoost ? 40 : 30, vBoost ? 7.6 : 6.8);
      surface = hslToHex(hsl.h, vBoost ? 34 : 24, vBoost ? 11.8 : 10.6);
      surfaceMuted = hslToHex(hsl.h, vBoost ? 30 : 22, vBoost ? 16.8 : 15.2);
      border = hslToHex(hsl.h, vBoost ? 34 : 24, vBoost ? 25.0 : 22.5);
      fg = hslToHex(hsl.h, 16, 96.5);
      fgMuted = hslToHex(hsl.h, 16, 68);
      const sRgb = hexToRgb(surface);
      headerBg = `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.78)`;
      bgGlow = `radial-gradient(ellipse 80% 55% at 50% -12%, rgba(${r}, ${g}, ${b}, ${
        vBoost ? 0.3 : 0.22
      }), transparent 68%), radial-gradient(ellipse 45% 40% at 92% 6%, rgba(${secRgb.r}, ${
        secRgb.g
      }, ${secRgb.b}, ${vBoost ? 0.16 : 0.12}), transparent 65%)`;
      cardShadow =
        '0 1px 0 rgba(255, 255, 255, 0.04) inset, 0 12px 30px -18px rgba(0, 0, 0, 0.58)';
    } else {
      bg = hslToHex(hsl.h, vBoost ? 48 : 36, vBoost ? 92.8 : 94.6);
      surface = hslToHex(hsl.h, vBoost ? 38 : 28, vBoost ? 98.2 : 98.8);
      surfaceMuted = hslToHex(hsl.h, vBoost ? 42 : 32, vBoost ? 88.2 : 90.8);
      border = hslToHex(hsl.h, vBoost ? 36 : 26, vBoost ? 80.5 : 83.5);
      fg = hslToHex(hsl.h, 24, 10.5);
      fgMuted = hslToHex(hsl.h, 18, 39.5);
      const sRgb = hexToRgb(surface);
      headerBg = `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.80)`;
      bgGlow = `radial-gradient(ellipse 85% 50% at 50% -10%, rgba(${r}, ${g}, ${b}, ${
        vBoost ? 0.24 : 0.16
      }), transparent 68%), radial-gradient(ellipse 45% 38% at 92% 4%, rgba(${secRgb.r}, ${
        secRgb.g
      }, ${secRgb.b}, ${vBoost ? 0.15 : 0.1}), transparent 65%)`;
      cardShadow = `0 1px 2px rgba(${r}, ${g}, ${b}, 0.06), 0 10px 26px -18px rgba(${r}, ${g}, ${b}, 0.16)`;
    }
  }

  const heatHue = isNeutralBrand ? 160 : hsl.h;
  const heatSat = isNeutralBrand ? 0 : Math.max(48, Math.min(86, hsl.s));
  const heatmapColors: [string, string, string, string] = isDark
    ? isNeutralBrand
      ? ['#27272A', '#52525B', '#A1A1AA', '#E4E4E7']
      : [
          hslToHex(heatHue, Math.max(30, heatSat * 0.6), 19),
          hslToHex(heatHue, Math.max(40, heatSat * 0.78), 32),
          hslToHex(heatHue, heatSat, 48),
          hslToHex(heatHue, Math.min(92, heatSat + 6), 64),
        ]
    : isNeutralBrand
      ? ['#D4D4D8', '#A1A1AA', '#52525B', '#18181B']
      : [
          hslToHex(heatHue, Math.max(45, heatSat * 0.85), 88),
          hslToHex(heatHue, Math.max(50, heatSat * 0.9), 70),
          hslToHex(heatHue, heatSat, 46),
          hslToHex(heatHue, Math.min(92, heatSat + 6), 31),
        ];

  const contrastRatio = Number(getContrastRatio(brand, brandFg).toFixed(2));
  const wcagLevel: ResolvedThemeTokens['wcagLevel'] =
    contrastRatio >= 7 ? 'AAA' : contrastRatio >= 4.5 ? 'AA' : 'AA Large';

  return {
    brand,
    brandHover,
    brandFg,
    brandText,
    brandSoft,
    brandBorder,
    brandRing,
    brandSecondary,
    bg,
    surface,
    surfaceMuted,
    border,
    fg,
    fgMuted,
    headerBg,
    bgGlow,
    cardShadow,
    heatmapColors,
    contrastRatio,
    wcagLevel,
    activeHex: brand,
  };
}

export function parseThemePalette(raw?: string | null): ThemePaletteState {
  if (!raw) return { ...DEFAULT_THEME_PALETTE_STATE };
  try {
    const parsed = JSON.parse(raw) as Partial<ThemePaletteState>;
    const mode = parsed.mode === 'custom' ? 'custom' : 'preset';
    const presetId = isValidPresetId(parsed.presetId)
      ? parsed.presetId
      : DEFAULT_THEME_PALETTE_STATE.presetId;
    const customHex = normalizeHex(parsed.customHex) ?? DEFAULT_THEME_PALETTE_STATE.customHex;
    const surfaceTint: SurfaceTintMode =
      parsed.surfaceTint === 'neutral' ||
      parsed.surfaceTint === 'tinted' ||
      parsed.surfaceTint === 'vibrant'
        ? parsed.surfaceTint
        : DEFAULT_THEME_PALETTE_STATE.surfaceTint;
    const recentColors = Array.isArray(parsed.recentColors)
      ? parsed.recentColors
          .map((c) => normalizeHex(typeof c === 'string' ? c : null))
          .filter((c): c is string => Boolean(c))
          .slice(0, 6)
      : [...DEFAULT_THEME_PALETTE_STATE.recentColors];

    return {
      mode,
      presetId,
      customHex,
      surfaceTint,
      recentColors:
        recentColors.length > 0
          ? recentColors
          : [...DEFAULT_THEME_PALETTE_STATE.recentColors],
    };
  } catch {
    return { ...DEFAULT_THEME_PALETTE_STATE };
  }
}

export function serializeThemePalette(state: ThemePaletteState): string {
  return JSON.stringify({
    mode: state.mode,
    presetId: state.presetId,
    customHex: normalizeHex(state.customHex) ?? DEFAULT_THEME_PALETTE_STATE.customHex,
    surfaceTint: state.surfaceTint,
    recentColors: state.recentColors.slice(0, 6),
  });
}

export function applyThemeTokensToDocument(tokens: ResolvedThemeTokens): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--brand', tokens.brand);
  root.style.setProperty('--brand-hover', tokens.brandHover);
  root.style.setProperty('--brand-fg', tokens.brandFg);
  root.style.setProperty('--brand-text', tokens.brandText);
  root.style.setProperty('--brand-soft', tokens.brandSoft);
  root.style.setProperty('--brand-border', tokens.brandBorder);
  root.style.setProperty('--brand-ring', tokens.brandRing);
  root.style.setProperty('--brand-secondary', tokens.brandSecondary);
  root.style.setProperty('--bg', tokens.bg);
  root.style.setProperty('--surface', tokens.surface);
  root.style.setProperty('--surface-muted', tokens.surfaceMuted);
  root.style.setProperty('--border', tokens.border);
  root.style.setProperty('--fg', tokens.fg);
  root.style.setProperty('--fg-muted', tokens.fgMuted);
  root.style.setProperty('--header-bg', tokens.headerBg);
  root.style.setProperty('--bg-glow', tokens.bgGlow);
  root.style.setProperty('--card-shadow', tokens.cardShadow);
}

/**
 * Generates an inline boot script placed in `<head>` to apply the persisted custom theme
 * before first paint and avoid color flash (FOUC).
 */
export function buildThemeInitScript(): string {
  const presetsJson = JSON.stringify(
    THEME_PRESETS.map((p) => ({
      id: p.id,
      lightHex: p.lightHex,
      darkHex: p.darkHex,
      secondaryHex: p.secondaryHex,
    }))
  );
  return `(function(){try{var raw=localStorage.getItem(${JSON.stringify(
    THEME_STORAGE_KEY
  )})||localStorage.getItem(${JSON.stringify(
    LEGACY_THEME_STORAGE_KEY
  )});if(!raw)return;var s=JSON.parse(raw);var t=localStorage.getItem('theme');var d=document.documentElement.classList.contains('dark')||(t!=='light'&&(t==='dark'||!t||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches)));var p=${presetsJson};var f=p[0];for(var i=0;i<p.length;i++){if(p[i].id===s.presetId){f=p[i];break;}}var hex=(s.mode==='custom'&&/^#[0-9A-Fa-f]{6}$/.test(s.customHex||''))?s.customHex:(d?f.darkHex:f.lightHex);var root=document.documentElement;root.style.setProperty('--brand',hex);root.style.setProperty('--brand-text',hex);root.style.setProperty('--brand-secondary',f.secondaryHex);}catch(e){}})();`;
}
