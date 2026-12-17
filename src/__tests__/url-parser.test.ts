import { describe, expect, it } from 'vitest';
import { parseMultiSourceInput } from '@/collectors/url-parser';

describe('parseMultiSourceInput', () => {
  it('parses GitHub HTTPS, releases, and SSH URLs', () => {
    const res1 = parseMultiSourceInput('https://github.com/dsh-market/dsh-market/releases');
    expect(res1.githubRepos).toEqual(['dsh-market/dsh-market']);

    const res2 = parseMultiSourceInput('git@github.com:AnonyJcy/dsh-j-space.git');
    expect(res2.githubRepos).toEqual(['AnonyJcy/dsh-j-space']);
  });

  it('parses awesome-dsh-plugin and dsh.so URLs including subpackage syntax', () => {
    const res1 = parseMultiSourceInput(
      'https://awesome-dsh-plugin.com/p/AlexisVon/dsh-living--packages-core/'
    );
    expect(res1.githubRepos).toEqual(['AlexisVon/dsh-living']);
    expect(res1.dshKeys).toEqual(['AlexisVon/dsh-living']);

    const res2 = parseMultiSourceInput('https://dsh.so/plugin/@dsh-market/dsh-market');
    expect(res2.githubRepos).toEqual(['dsh-market/dsh-market']);
    expect(res2.dshKeys).toEqual(['dsh-market/dsh-market']);
  });

  it('parses dsh CLI and npm/pnpm CLI commands', () => {
    const res1 = parseMultiSourceInput('dsh plugin --profile web add @anonyjcy/dsh-j-space');
    expect(res1.npmPackages).toEqual(['@anonyjcy/dsh-j-space']);
    expect(res1.dshKeys).toEqual(['@anonyjcy/dsh-j-space']);

    const res2 = parseMultiSourceInput('pnpm add -D @scope/my-plugin');
    expect(res2.npmPackages).toEqual(['@scope/my-plugin']);
  });

  it('parses npm, npmmirror, VS Code Marketplace, and Open VSX URLs in multi-line paste', () => {
    const multi = [
      'https://github.com/prettier/prettier-vscode',
      'https://www.npmjs.com/package/@scope/my-pkg?activeTab=readme',
      'https://npmmirror.com/package/dshmarket',
      'https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode',
      'https://open-vsx.org/extension/esbenp/prettier-vscode',
    ].join('\n');

    const res = parseMultiSourceInput(multi);
    expect(res.githubRepos).toEqual(['prettier/prettier-vscode']);
    expect(res.npmPackages).toEqual(['@scope/my-pkg', 'dshmarket']);
    expect(res.vscodeIds).toEqual(['esbenp.prettier-vscode']);
    expect(res.openvsxIds).toEqual(['esbenp.prettier-vscode']);
    expect(res.chips.length).toBeGreaterThanOrEqual(5);
  });
});
