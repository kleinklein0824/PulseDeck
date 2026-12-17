const fs = require('node:fs');
const path = require('node:path');

exports.default = async function afterPack(context) {
  const srcModules = path.resolve(process.cwd(), 'desktop-stage', 'standalone', 'node_modules');
  const destModules = path.join(context.appOutDir, 'resources', 'standalone', 'node_modules');

  if (!fs.existsSync(srcModules)) {
    throw new Error(`afterPack: missing ${srcModules}`);
  }

  console.log(`  • afterPack: copying standalone node_modules -> ${destModules}`);
  fs.rmSync(destModules, { recursive: true, force: true });
  fs.cpSync(srcModules, destModules, { recursive: true, dereference: true });
};
