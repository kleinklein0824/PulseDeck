import { describe, expect, it } from 'vitest';
import { sampleStarPages } from '@/collectors/star-history';
import {
  computeForecast,
  computeNextMilestone,
  deduplicateAndSumRepoStars,
} from '@/lib/analytics';
import { renderShareCardSvg } from '@/lib/share-card-svg';

describe('sampleStarPages', () => {
  it('returns all pages when repo stars <= maxSamples * 100', () => {
    expect(sampleStarPages(350, 10)).toEqual([1, 2, 3, 4]);
    expect(sampleStarPages(0, 10)).toEqual([]);
  });

  it('caps sampled pages at GitHub 400-page REST limit for large repos', () => {
    const pages = sampleStarPages(65000, 10);
    expect(pages).toHaveLength(10);
    expect(pages[0]).toBe(1);
    expect(pages[pages.length - 1]).toBe(400);
  });
});

describe('deduplicateAndSumRepoStars', () => {
  it('prefers github_api over dsh_catalog for the same repo and sums unique repos', () => {
    const res = deduplicateAndSumRepoStars([
      { repoSlug: 'dsh-market/dsh-market', stars: 14382, source: 'dsh_catalog' },
      { repoSlug: 'dsh-market/dsh-market', stars: 14404, source: 'github_api' },
      { repoSlug: 'prettier/prettier-vscode', stars: 5200, source: 'github_api' },
    ]);
    expect(res.totalStars).toBe(14404 + 5200);
    expect(res.source).toBe('github_api');
    expect(res.byRepo.size).toBe(2);
  });
});

describe('computeNextMilestone & computeForecast', () => {
  it('calculates milestone progress and ETA days', () => {
    const m = computeNextMilestone(7500, 500);
    expect(m.target).toBe(10_000);
    expect(m.progressPct).toBe(75);
    expect(m.etaDays).toBe(5);
  });

  it('produces non-negative 14-day forecast dates and values', () => {
    const f = computeForecast('2026-12-08', [100, 110, 120, 130, 140, 150, 160], 14);
    expect(f.dates).toHaveLength(14);
    expect(f.dates[0]).toBe('2026-12-09');
    expect(f.dates[13]).toBe('2026-12-22');
    expect(f.values.every((v) => v >= 0)).toBe(true);
    expect(f.upper[0]).toBeGreaterThanOrEqual(f.values[0]);
    expect(f.lower[0]).toBeLessThanOrEqual(f.values[0]);
  });
});

describe('renderShareCardSvg', () => {
  it('renders valid 640x240 SVG with XML escaping', () => {
    const svg = renderShareCardSvg({
      title: 'My <Plugin>',
      subtitle: 'owner/repo',
      totalDownloads: 5902535,
      growth30dPct: 14.2,
      stars: 14404,
      marketRank: 3,
      sparkline: [100, 120, 140, 160],
      channels: [
        { label: 'npm', color: '#E11D48', sharePct: 60 },
        { label: 'npmmirror', color: '#0EA5E9', sharePct: 40 },
      ],
    });
    expect(svg).toContain('width="640" height="240"');
    expect(svg).toContain('My &lt;Plugin&gt;');
    expect(svg).toContain('5.90M');
    expect(svg).toContain('DSH #3');
  });
});
