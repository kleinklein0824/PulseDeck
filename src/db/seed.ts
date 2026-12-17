import { nanoid } from 'nanoid';
import { count } from 'drizzle-orm';
import { db, ensureSchema } from './index';
import { projects, targets } from './schema';

async function seed() {
  await ensureSchema();
  const force = process.argv.includes('--force');

  const [{ value: existingCount }] = await db.select({ value: count() }).from(projects);
  if (existingCount > 0 && !force) {
    console.log(`Seed skipped: ${existingCount} project(s) already exist. Pass --force to add missing defaults.`);
    return;
  }

  const now = new Date();
  const dshProjectId = nanoid();
  const prettierProjectId = nanoid();

  await db
    .insert(projects)
    .values([
      {
        id: dshProjectId,
        slug: 'dsh-market',
        name: 'dsh-market',
        description:
          'Visual plugin marketplace for DeepSeek Harness — tracks npm, npmmirror (China mirror), GitHub Releases, and dsh-market catalog rank.',
        repoUrl: 'https://github.com/dsh-market/dsh-market',
        homepageUrl: 'https://dshmarket.com',
        iconUrl: 'https://avatars.githubusercontent.com/u/316826596?v=4',
        isPublic: true,
        sortOrder: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: prettierProjectId,
        slug: 'prettier-vscode',
        name: 'Prettier Code Formatter',
        description:
          'Multi-marketplace showcase: VS Code Marketplace (Installs vs Updates), Open VSX Registry, and npm core package.',
        repoUrl: 'https://github.com/prettier/prettier-vscode',
        homepageUrl: 'https://prettier.io',
        iconUrl: 'https://avatars.githubusercontent.com/u/25822731?v=4',
        isPublic: true,
        sortOrder: 2,
        createdAt: now,
        updatedAt: now,
      },
    ])
    .onConflictDoNothing({ target: projects.slug });

  const seededProjects = await db.select().from(projects);
  const dshProj = seededProjects.find((p) => p.slug === 'dsh-market');
  const prettierProj = seededProjects.find((p) => p.slug === 'prettier-vscode');

  if (dshProj) {
    await db
      .insert(targets)
      .values([
        {
          id: nanoid(),
          projectId: dshProj.id,
          platform: 'npm',
          identifier: 'dshmarket',
          displayName: 'npm · dshmarket',
          countsTowardTotal: true,
          externalUrl: 'https://www.npmjs.com/package/dshmarket',
          enabled: true,
        },
        {
          id: nanoid(),
          projectId: dshProj.id,
          platform: 'npmmirror',
          identifier: 'dshmarket',
          displayName: 'npmmirror · dshmarket',
          countsTowardTotal: true,
          externalUrl: 'https://npmmirror.com/package/dshmarket',
          enabled: true,
        },
        {
          id: nanoid(),
          projectId: dshProj.id,
          platform: 'github_release',
          identifier: 'dsh-market/dsh-market',
          displayName: 'GitHub Releases · dsh-market',
          countsTowardTotal: true,
          externalUrl: 'https://github.com/dsh-market/dsh-market/releases',
          enabled: true,
        },
        {
          id: nanoid(),
          projectId: dshProj.id,
          platform: 'dsh_market',
          identifier: 'dsh-market/dsh-market',
          displayName: 'DSH Market Catalog · dshmarket',
          countsTowardTotal: false,
          externalUrl: 'https://awesome-dsh-plugin.com/p/dsh-market/dsh-market/',
          enabled: true,
        },
      ])
      .onConflictDoNothing();
  }

  if (prettierProj) {
    await db
      .insert(targets)
      .values([
        {
          id: nanoid(),
          projectId: prettierProj.id,
          platform: 'vscode',
          identifier: 'esbenp.prettier-vscode',
          displayName: 'VS Code · esbenp.prettier-vscode',
          countsTowardTotal: true,
          externalUrl: 'https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode',
          enabled: true,
        },
        {
          id: nanoid(),
          projectId: prettierProj.id,
          platform: 'openvsx',
          identifier: 'esbenp.prettier-vscode',
          displayName: 'Open VSX · esbenp.prettier-vscode',
          countsTowardTotal: true,
          externalUrl: 'https://open-vsx.org/extension/esbenp/prettier-vscode',
          enabled: true,
        },
        {
          id: nanoid(),
          projectId: prettierProj.id,
          platform: 'npm',
          identifier: 'prettier',
          displayName: 'npm · prettier',
          countsTowardTotal: true,
          externalUrl: 'https://www.npmjs.com/package/prettier',
          enabled: true,
        },
      ])
      .onConflictDoNothing();
  }

  console.log('Seed completed cleanly.');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
