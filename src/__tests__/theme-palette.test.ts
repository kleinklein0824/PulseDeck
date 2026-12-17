import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_PALETTE_STATE,
  getContrastRatio,
  hexToHsv,
  hsvToHex,
  normalizeHex,
  parseThemePalette,
  pickReadableForeground,
  resolveThemeTokens,
  serializeThemePalette,
  THEME_PRESETS,
} from '@/lib/theme-palette';

const HEX_RE = /^#[0-9A-F]{6}$/;

describe('theme-palette engine', () => {
  it('resolves all 8 Apple/Google/PulseDeck presets with valid hex tokens in light and dark mode', () => {
    expect(THEME_PRESETS).toHaveLength(8);
    for (const preset of THEME_PRESETS) {
      for (const isDark of [false, true]) {
        const tokens = resolveThemeTokens(
          {
            ...DEFAULT_THEME_PALETTE_STATE,
            mode: 'preset',
            presetId: preset.id,
          },
          isDark
        );
        expect(tokens.brand).toMatch(HEX_RE);
        expect(tokens.brandHover).toMatch(HEX_RE);
        expect(tokens.brandText).toMatch(HEX_RE);
        expect(tokens.brandSecondary).toMatch(HEX_RE);
        expect(tokens.bg).toMatch(HEX_RE);
        expect(tokens.surface).toMatch(HEX_RE);
        expect(tokens.surfaceMuted).toMatch(HEX_RE);
        expect(tokens.border).toMatch(HEX_RE);
        expect(tokens.heatmapColors).toHaveLength(4);
        for (const h of tokens.heatmapColors) {
          expect(h).toMatch(HEX_RE);
        }
        expect(tokens.contrastRatio).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('normalizes hex inputs and preserves HSV round-trip accuracy', () => {
    expect(normalizeHex('07f')).toBe('#0077FF');
    expect(normalizeHex('  #1a73e8  ')).toBe('#1A73E8');
    expect(normalizeHex('invalid')).toBeNull();

    const hsv = hexToHsv('#007AFF');
    const roundTrip = hsvToHex(hsv.h, hsv.s, hsv.v);
    expect(roundTrip).toBe('#007AFF');
  });

  it('computes WCAG contrast ratio and picks accessible button foreground', () => {
    expect(getContrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 1);
    expect(pickReadableForeground('#FFEB3B')).toBe('#09090B');
    expect(pickReadableForeground('#1A73E8')).toBe('#FFFFFF');
  });

  it('distinguishes neutral, tinted, and vibrant full-theme surfaces with readable foreground contrast', () => {
    const neutral = resolveThemeTokens(
      {
        ...DEFAULT_THEME_PALETTE_STATE,
        presetId: 'apple-blue',
        surfaceTint: 'neutral',
      },
      false
    );
    const tinted = resolveThemeTokens(
      {
        ...DEFAULT_THEME_PALETTE_STATE,
        presetId: 'apple-blue',
        surfaceTint: 'tinted',
      },
      false
    );
    const vibrantDark = resolveThemeTokens(
      {
        ...DEFAULT_THEME_PALETTE_STATE,
        presetId: 'apple-indigo',
        surfaceTint: 'vibrant',
      },
      true
    );

    expect(DEFAULT_THEME_PALETTE_STATE.surfaceTint).toBe('tinted');
    expect(neutral.bg).toBe('#FAFAFA');
    expect(neutral.bgGlow).toBe('none');
    expect(tinted.bg).not.toBe(neutral.bg);
    expect(tinted.border).not.toBe(neutral.border);
    expect(tinted.bgGlow).toContain('radial-gradient');
    expect(tinted.headerBg).toContain('rgba(');
    expect(getContrastRatio(tinted.fg, tinted.surface)).toBeGreaterThanOrEqual(7);
    expect(getContrastRatio(tinted.fg, tinted.bg)).toBeGreaterThanOrEqual(7);

    expect(vibrantDark.bg).toMatch(HEX_RE);
    expect(vibrantDark.bgGlow).toContain('radial-gradient');
    expect(getContrastRatio(vibrantDark.fg, vibrantDark.surface)).toBeGreaterThanOrEqual(7);
    expect(getContrastRatio(vibrantDark.fg, vibrantDark.bg)).toBeGreaterThanOrEqual(7);
  });

  it('safely parses and serializes theme palette JSON', () => {
    expect(parseThemePalette('not-json')).toEqual(DEFAULT_THEME_PALETTE_STATE);
    expect(parseThemePalette(null)).toEqual(DEFAULT_THEME_PALETTE_STATE);

    const custom = {
      mode: 'custom' as const,
      presetId: 'google-blue' as const,
      customHex: '#FF4F79',
      surfaceTint: 'tinted' as const,
      recentColors: ['#FF4F79', '#007AFF'],
    };
    const round = parseThemePalette(serializeThemePalette(custom));
    expect(round.mode).toBe('custom');
    expect(round.customHex).toBe('#FF4F79');
    expect(round.surfaceTint).toBe('tinted');
  });
});
