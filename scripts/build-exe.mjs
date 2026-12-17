import { spawnSync } from 'node:child_process';

const env = {
  ...process.env,
  ELECTRON_MIRROR: process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/',
  ELECTRON_BUILDER_BINARIES_MIRROR:
    process.env.ELECTRON_BUILDER_BINARIES_MIRROR ||
    'https://npmmirror.com/mirrors/electron-builder-binaries/',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
};

function runStep(label, cmd, args) {
  console.log(`\n=== ${label} ===`);
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: true,
    env,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

runStep('1/4 Generate Desktop Icon', 'node', ['scripts/generate-icon.mjs']);
runStep('2/4 Build Next.js Standalone', 'pnpm', ['build']);
runStep('3/4 Stage Standalone Runtime', 'node', ['scripts/prepare-standalone.mjs']);
runStep('4/4 Package Windows .exe', 'pnpm', ['exec', 'electron-builder', '--win', '--x64']);
