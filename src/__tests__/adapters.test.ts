import { describe, expect, it } from 'vitest';
import { encodeNpmRegistryName, formatNpmDownloadsPath } from '@/collectors/adapters/npm';
import { invertNpmMirrorVersions } from '@/collectors/adapters/npmmirror';
import { parseVSCodeStats } from '@/collectors/adapters/vscode';
import { getAdapter } from '@/collectors/registry';

describe('npm & npmmirror helpers', () => {
  it('encodes scoped package names properly for registry vs downloads API', () => {
    expect(encodeNpmRegistryName('@scope/my-pkg')).toBe('%40scope%2Fmy-pkg');
    expect(formatNpmDownloadsPath('@scope/my-pkg')).toBe('@scope/my-pkg');
    expect(formatNpmDownloadsPath('dshmarket')).toBe('dshmarket');
  });

  it('inverts npmmirror per-version breakdown into top versions per day', () => {
    const map = invertNpmMirrorVersions({
      '1.0.0': [{ day: '2026-12-08', downloads: 12 }],
      '1.86.1': [{ day: '2026-12-08', downloads: 15763 }],
      '1.87.0': [{ day: '2026-12-08', downloads: 145 }],
    });
    const dayObj = map.get('2026-12-08');
    expect(dayObj).toBeDefined();
    expect(Object.keys(dayObj!)).toEqual(['1.86.1', '1.87.0', '1.0.0']);
    expect(dayObj!['1.86.1']).toBe(15763);
  });
});

describe('VS Code Marketplace stats parser', () => {
  it('separates install and updateCount accurately', () => {
    const parsed = parseVSCodeStats([
      { statisticName: 'install', value: 45123456 },
      { statisticName: 'updateCount', value: 12000000 },
      { statisticName: 'averagerating', value: 4.567 },
      { statisticName: 'ratingcount', value: 3821 },
    ]);
    expect(parsed).toEqual({
      installs: 45123456,
      updates: 12000000,
      ratingAvg: 4.57,
      ratingCount: 3821,
    });
  });
});

describe('Adapter Registry defaults', () => {
  it('excludes dsh_market from total sum by default to avoid double counting', () => {
    expect(getAdapter('dsh_market').defaultCountsTowardTotal).toBe(false);
    expect(getAdapter('npm').defaultCountsTowardTotal).toBe(true);
    expect(getAdapter('npmmirror').defaultCountsTowardTotal).toBe(true);
    expect(getAdapter('github_release').defaultCountsTowardTotal).toBe(true);
    expect(getAdapter('vscode').defaultCountsTowardTotal).toBe(true);
    expect(getAdapter('openvsx').defaultCountsTowardTotal).toBe(true);
  });
});
