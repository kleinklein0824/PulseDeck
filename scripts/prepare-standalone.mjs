import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const nextStandalone = path.join(root, '.next', 'standalone');
const nextStatic = path.join(root, '.next', 'static');
const publicDir = path.join(root, 'public');
const stageRoot = path.join(root, 'desktop-stage');
const stageStandalone = path.join(stageRoot, 'standalone');

if (!fs.existsSync(path.join(nextStandalone, 'server.js'))) {
  console.error('Missing .next/standalone/server.js. Run `pnpm build` first.');
  process.exit(1);
}

/**
 * Recursively copies a directory tree physically, dereferencing every symlink/junction
 * and never creating symlinks in `dest`. Skips `.pnpm` folders and guards against cycles.
 */
function copyRealDir(src, dest, visited = new Set()) {
  const realSrc = fs.realpathSync(src);
  if (visited.has(realSrc)) return;
  const stat = fs.statSync(realSrc);
  if (!stat.isDirectory()) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(realSrc, dest);
    return;
  }

  visited.add(realSrc);
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(realSrc, { withFileTypes: true })) {
    if (entry.name === '.pnpm') continue;
    const srcChild = path.join(realSrc, entry.name);
    const destChild = path.join(dest, entry.name);
    let childStat;
    try {
      childStat = fs.statSync(srcChild);
    } catch {
      continue; // skip broken symlinks
    }
    if (childStat.isDirectory()) {
      copyRealDir(srcChild, destChild, visited);
    } else if (childStat.isFile()) {
      fs.copyFileSync(fs.realpathSync(srcChild), destChild);
    }
  }
  visited.delete(realSrc);
}

fs.rmSync(stageRoot, { recursive: true, force: true });
fs.mkdirSync(stageStandalone, { recursive: true });

console.log('Staging .next/standalone (excluding node_modules)...');
for (const entry of fs.readdirSync(nextStandalone, { withFileTypes: true })) {
  if (entry.name === 'node_modules') continue;
  const srcItem = path.join(nextStandalone, entry.name);
  const destItem = path.join(stageStandalone, entry.name);
  const st = fs.statSync(srcItem);
  if (st.isDirectory()) {
    copyRealDir(srcItem, destItem);
  } else if (st.isFile()) {
    fs.copyFileSync(fs.realpathSync(srcItem), destItem);
  }
}

if (fs.existsSync(nextStatic)) {
  const targetStatic = path.join(stageStandalone, '.next', 'static');
  copyRealDir(nextStatic, targetStatic);
}

if (fs.existsSync(publicDir)) {
  copyRealDir(publicDir, path.join(stageStandalone, 'public'));
}

// Build a completely flat, zero-symlink node_modules tree for standalone portability
const standaloneNodeModules = path.join(nextStandalone, 'node_modules');
const stageNodeModules = path.join(stageStandalone, 'node_modules');
const rootNodeModules = path.join(root, 'node_modules');
fs.mkdirSync(stageNodeModules, { recursive: true });

const placedPackages = new Set();

function copyPackage(pkgName, srcDir) {
  if (placedPackages.has(pkgName)) return false;
  let realDir;
  try {
    realDir = fs.realpathSync(srcDir);
    if (!fs.statSync(realDir).isDirectory()) return false;
  } catch {
    return false;
  }
  const destDir = path.join(stageNodeModules, ...pkgName.split('/'));
  if (fs.existsSync(destDir)) {
    placedPackages.add(pkgName);
    return false;
  }
  copyRealDir(realDir, destDir);
  placedPackages.add(pkgName);
  return true;
}

function scanAndCopyFromDir(nmDir) {
  if (!fs.existsSync(nmDir)) return;
  for (const entry of fs.readdirSync(nmDir, { withFileTypes: true })) {
    if (entry.name === '.pnpm' || entry.name === '.bin') continue;
    const full = path.join(nmDir, entry.name);
    if (entry.name.startsWith('@')) {
      let scopeStat;
      try {
        scopeStat = fs.statSync(full);
      } catch {
        continue;
      }
      if (!scopeStat.isDirectory()) continue;
      for (const sub of fs.readdirSync(full, { withFileTypes: true })) {
        const pkgName = `${entry.name}/${sub.name}`;
        copyPackage(pkgName, path.join(full, sub.name));
      }
    } else {
      copyPackage(entry.name, full);
    }
  }
}

// Pass 1: Authoritative top-level packages in .next/standalone/node_modules
console.log('Pass 1: Copying authoritative top-level packages...');
scanAndCopyFromDir(standaloneNodeModules);

// Pass 2: Hoist all transitive packages from .next/standalone/node_modules/.pnpm (descending so newer patch versions win)
const standalonePnpmDir = path.join(standaloneNodeModules, '.pnpm');
if (fs.existsSync(standalonePnpmDir)) {
  console.log('Pass 2: Hoisting transitive .pnpm packages...');
  const pnpmEntries = fs
    .readdirSync(standalonePnpmDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'node_modules')
    .map((d) => d.name)
    .sort((a, b) => b.localeCompare(a));

  for (const entryName of pnpmEntries) {
    const innerNm = path.join(standalonePnpmDir, entryName, 'node_modules');
    scanAndCopyFromDir(innerNm);
  }
}

// Pass 3: Fallback safety net for critical Next.js & @libsql runtime packages from workspace root
function ensurePkgFromRoot(pkgName) {
  if (placedPackages.has(pkgName)) return;
  const directSrc = path.join(rootNodeModules, ...pkgName.split('/'));
  if (fs.existsSync(directSrc) && copyPackage(pkgName, directSrc)) {
    return;
  }
  const rootPnpmDir = path.join(rootNodeModules, '.pnpm');
  if (!fs.existsSync(rootPnpmDir)) return;
  const candidates = fs.readdirSync(rootPnpmDir).sort((a, b) => b.localeCompare(a));
  for (const entry of candidates) {
    const candidate = path.join(rootPnpmDir, entry, 'node_modules', ...pkgName.split('/'));
    if (fs.existsSync(candidate) && copyPackage(pkgName, candidate)) {
      return;
    }
  }
}

const extraRuntimePackages = [
  'next',
  'react',
  'react-dom',
  '@swc/helpers',
  '@next/env',
  'styled-jsx',
  'client-only',
  '@libsql/client',
  '@libsql/core',
  '@libsql/hrana-client',
  '@libsql/isomorphic-fetch',
  '@libsql/isomorphic-ws',
  '@libsql/win32-x64-msvc',
  'libsql',
  '@neon-rs/load',
  'js-base64',
  'promise-limit',
  'detect-libc',
  'undici',
  'ws',
  'semver',
  'sharp',
  '@img/colour',
  '@img/sharp-win32-x64',
];

console.log('Pass 3: Ensuring critical runtime packages...');
for (const pkg of extraRuntimePackages) {
  ensurePkgFromRoot(pkg);
}

// Self-check assertions: zero .pnpm, zero symlinks, critical files physically present
if (fs.existsSync(path.join(stageNodeModules, '.pnpm'))) {
  throw new Error('Self-check failed: .pnpm directory still exists in staged node_modules');
}

function assertNoSymlinks(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const lst = fs.lstatSync(full);
    if (lst.isSymbolicLink()) {
      throw new Error(`Self-check failed: symlink found at ${full}`);
    }
    if (lst.isDirectory()) {
      assertNoSymlinks(full);
    }
  }
}
assertNoSymlinks(stageNodeModules);

const requiredPaths = [
  path.join(stageNodeModules, '@swc', 'helpers', 'package.json'),
  path.join(stageNodeModules, 'next', 'package.json'),
  path.join(stageNodeModules, '@libsql', 'client', 'package.json'),
  path.join(stageNodeModules, '@libsql', 'win32-x64-msvc', 'index.node'),
  path.join(stageNodeModules, 'undici', 'package.json'),
];
for (const reqPath of requiredPaths) {
  if (!fs.existsSync(reqPath)) {
    throw new Error(`Self-check failed: missing required runtime file ${reqPath}`);
  }
}

// Count staged files & bytes
let fileCount = 0;
let totalBytes = 0;
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else {
      fileCount++;
      totalBytes += fs.statSync(full).size;
    }
  }
}
walk(stageStandalone);

console.log(
  `Prepared flat zero-symlink desktop-stage/standalone: ${placedPackages.size} packages, ${fileCount} files (${(totalBytes / 1024 / 1024).toFixed(1)} MB)`
);
