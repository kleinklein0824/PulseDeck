import type { PlatformType } from './types';

export interface ParsedSourceChip {
  platform: PlatformType | 'github';
  identifier: string;
  raw: string;
  label: string;
}

export interface ParsedMultiInput {
  githubRepos: string[];
  npmPackages: string[];
  dshKeys: string[];
  vscodeIds: string[];
  openvsxIds: string[];
  chips: ParsedSourceChip[];
}

function addUnique(arr: string[], val: string) {
  const v = val.trim();
  if (v && !arr.some((x) => x.toLowerCase() === v.toLowerCase())) {
    arr.push(v);
  }
}

function cleanToken(raw: string): string {
  return raw.trim().replace(/^["'`<(]+|[>"'`,;)]+$/g, '');
}

/**
 * Splits CLI commands, URLs, commas, and multi-line pastes into normalized platform identifiers.
 */
export function parseMultiSourceInput(input: string): ParsedMultiInput {
  const githubRepos: string[] = [];
  const npmPackages: string[] = [];
  const dshKeys: string[] = [];
  const vscodeIds: string[] = [];
  const openvsxIds: string[] = [];
  const chips: ParsedSourceChip[] = [];
  const seenChips = new Set<string>();

  const pushChip = (
    platform: PlatformType | 'github',
    identifier: string,
    raw: string,
    label: string
  ) => {
    const key = `${platform}:${identifier.toLowerCase()}`;
    if (seenChips.has(key)) return;
    seenChips.add(key);
    chips.push({ platform, identifier, raw, label });
  };

  // Pre-extract CLI command patterns across lines before token splitting
  const lines = input.split(/\r?\n/);
  const remainingTokens: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // dsh plugin [--profile xxx] add <pkg-or-url>
    const dshCliMatch = line.match(
      /\bdsh\s+plugin(?:\s+--?[a-z-]+(?:\s+\S+)?)?\s+add\s+([^\s]+)/i
    );
    if (dshCliMatch) {
      const target = cleanToken(dshCliMatch[1]);
      if (target.startsWith('github:')) {
        const repo = target.slice('github:'.length).replace(/\.git$/i, '');
        addUnique(githubRepos, repo);
        addUnique(dshKeys, repo);
        pushChip('github_release', repo, line, `GitHub · ${repo}`);
        pushChip('dsh_market', repo, line, `dsh-market · ${repo}`);
      } else if (target.startsWith('http://') || target.startsWith('https://')) {
        remainingTokens.push(target);
      } else {
        const pkg = target.replace(/@\d[\w.-]*$/, ''); // strip @version if not leading @
        addUnique(npmPackages, pkg);
        addUnique(dshKeys, pkg);
        pushChip('npm', pkg, line, `npm · ${pkg}`);
        pushChip('dsh_market', pkg, line, `dsh-market · ${pkg}`);
      }
      continue;
    }

    // npm i / npm install / pnpm add / yarn add / bun add <pkg>
    const pkgCliMatch = line.match(
      /^(?:npm\s+(?:i|install)|pnpm\s+(?:add|i)|yarn\s+add|bun\s+add)\s+(.+)$/i
    );
    if (pkgCliMatch) {
      const args = pkgCliMatch[1].split(/\s+/);
      for (const arg of args) {
        if (!arg || arg.startsWith('-')) continue;
        const cleaned = cleanToken(arg).replace(/(?!^)@[\w.-]+$/, '');
        if (cleaned) {
          addUnique(npmPackages, cleaned);
          pushChip('npm', cleaned, line, `npm · ${cleaned}`);
        }
      }
      continue;
    }

    // Split whitespace / commas on general lines
    for (const part of line.split(/[\s,]+/)) {
      const tok = cleanToken(part);
      if (tok) remainingTokens.push(tok);
    }
  }

  for (const token of remainingTokens) {
    // 1. GitHub HTTPS URL
    const ghHttps = token.match(
      /^https?:\/\/(?:www\.)?github\.com\/([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git)?(?:\/(?:releases|issues|pulls|tree|blob|actions|packages|wiki).*)?(?:[?#].*)?$/i
    );
    if (ghHttps) {
      const repo = ghHttps[1].replace(/\.git$/i, '');
      addUnique(githubRepos, repo);
      pushChip('github_release', repo, token, `GitHub · ${repo}`);
      continue;
    }

    // 2. GitHub SSH / shorthand github:owner/repo
    const ghSsh = token.match(
      /^(?:git@github\.com:|github:)([a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+?)(?:\.git)?$/i
    );
    if (ghSsh) {
      const repo = ghSsh[1];
      addUnique(githubRepos, repo);
      pushChip('github_release', repo, token, `GitHub · ${repo}`);
      continue;
    }

    // 3. awesome-dsh-plugin.com/p/owner/repo[--subpkg]/
    const awesomeDsh = token.match(
      /^https?:\/\/(?:www\.)?awesome-dsh-plugin\.com\/p\/([^/]+)\/([^/?#]+?)(?:--[^/?#]+)?\/?(?:[?#].*)?$/i
    );
    if (awesomeDsh) {
      const repo = `${awesomeDsh[1]}/${awesomeDsh[2]}`;
      addUnique(githubRepos, repo);
      addUnique(dshKeys, repo);
      pushChip('dsh_market', repo, token, `dsh-market · ${repo}`);
      continue;
    }

    // 4. dsh.so/plugin/@owner/name
    const dshSo = token.match(
      /^https?:\/\/(?:www\.|cdn\.)?dsh\.so\/plugin\/@?([^/]+)\/([^/?#.]+)(?:\.json)?(?:[?#].*)?$/i
    );
    if (dshSo) {
      const repo = `${dshSo[1]}/${dshSo[2]}`;
      addUnique(githubRepos, repo);
      addUnique(dshKeys, repo);
      pushChip('dsh_market', repo, token, `dsh-market · ${repo}`);
      continue;
    }

    // 5. npmjs.com/package/<pkg> or npmmirror.com/package/<pkg>
    const npmUrl = token.match(
      /^https?:\/\/(?:www\.)?(npmjs\.com|npmmirror\.com|registry\.npmjs\.org|registry\.npmmirror\.com)\/(?:package\/)?(@[^/?#]+\/[^/?#]+|[^/@?#][^/?#]*)(?:\/.*)?(?:[?#].*)?$/i
    );
    if (npmUrl) {
      const host = npmUrl[1].toLowerCase();
      const pkg = decodeURIComponent(npmUrl[2]);
      addUnique(npmPackages, pkg);
      pushChip(
        host.includes('npmmirror') ? 'npmmirror' : 'npm',
        pkg,
        token,
        `${host.includes('npmmirror') ? 'npmmirror' : 'npm'} · ${pkg}`
      );
      continue;
    }

    // 6. VS Code Marketplace URL
    if (/marketplace\.visualstudio\.com\/items/i.test(token)) {
      try {
        const u = new URL(token);
        const itemName = u.searchParams.get('itemName');
        if (itemName) {
          addUnique(vscodeIds, itemName);
          pushChip('vscode', itemName, token, `VS Code · ${itemName}`);
          continue;
        }
      } catch {
        // ignore invalid URL
      }
    }

    // 7. Open VSX URL
    const openVsxUrl = token.match(
      /^https?:\/\/(?:www\.)?open-vsx\.org\/extension\/([^/]+)\/([^/?#]+)(?:[/?#].*)?$/i
    );
    if (openVsxUrl) {
      const extId = `${openVsxUrl[1]}.${openVsxUrl[2]}`;
      addUnique(openvsxIds, extId);
      pushChip('openvsx', extId, token, `Open VSX · ${extId}`);
      continue;
    }

    // 8. Scoped npm package (@scope/name)
    if (/^@[a-z0-9_.-]+\/[a-z0-9_.-]+$/i.test(token)) {
      addUnique(npmPackages, token);
      pushChip('npm', token, token, `npm · ${token}`);
      continue;
    }

    // 9. Bare owner/repo
    if (/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(token)) {
      addUnique(githubRepos, token);
      pushChip('github_release', token, token, `GitHub · ${token}`);
      continue;
    }

    // 10. Bare publisher.extension (heuristic: has dot, no leading dot, lowercase/alnum/hyphen)
    if (
      /^[a-z0-9][a-z0-9-]*\.[a-z0-9][a-z0-9._-]*$/i.test(token) &&
      !token.endsWith('.js') &&
      !token.endsWith('.ts') &&
      !token.endsWith('.json')
    ) {
      addUnique(vscodeIds, token);
      addUnique(openvsxIds, token);
      pushChip('vscode', token, token, `VS Code / Open VSX · ${token}`);
      continue;
    }

    // 11. Bare npm package name (no slashes, valid npm characters)
    if (/^[a-z0-9][a-z0-9._-]{0,120}$/i.test(token)) {
      addUnique(npmPackages, token);
      pushChip('npm', token, token, `npm · ${token}`);
    }
  }

  return {
    githubRepos,
    npmPackages,
    dshKeys,
    vscodeIds,
    openvsxIds,
    chips,
  };
}
