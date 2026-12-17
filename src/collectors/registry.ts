import { DshMarketAdapter } from './adapters/dsh-market';
import { GitHubReleaseAdapter } from './adapters/github-release';
import { NpmAdapter } from './adapters/npm';
import { NpmMirrorAdapter } from './adapters/npmmirror';
import { OpenVSXAdapter } from './adapters/openvsx';
import { VSCodeMarketplaceAdapter } from './adapters/vscode';
import type { CollectorAdapter, PlatformType } from './types';

const adapters: Record<PlatformType, CollectorAdapter> = {
  npm: new NpmAdapter(),
  npmmirror: new NpmMirrorAdapter(),
  github_release: new GitHubReleaseAdapter(),
  dsh_market: new DshMarketAdapter(),
  vscode: new VSCodeMarketplaceAdapter(),
  openvsx: new OpenVSXAdapter(),
};

export function getAdapter(platform: string): CollectorAdapter {
  const adapter = adapters[platform as PlatformType];
  if (!adapter) {
    throw new Error(`Unsupported platform adapter: "${platform}"`);
  }
  return adapter;
}

export function listSupportedPlatforms(): PlatformType[] {
  return Object.keys(adapters) as PlatformType[];
}
