import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import { runSync } from '@/collectors/sync-orchestrator';
import { isAdminRequest } from '@/lib/auth';

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const [existing] = await db
    .select()
    .from(projects)
    .where(eq(projects.slug, 'dsh-market'))
    .limit(1);

  if (existing) {
    return NextResponse.json({ project: existing, alreadyExists: true });
  }

  const projectId = nanoid();
  const now = new Date();
  await db.insert(projects).values({
    id: projectId,
    slug: 'dsh-market',
    name: 'dsh-market',
    description:
      'Visual plugin marketplace for DeepSeek Harness — tracks npm, npmmirror, GitHub Releases, and dsh-market catalog rank.',
    repoUrl: 'https://github.com/dsh-market/dsh-market',
    homepageUrl: 'https://dshmarket.com',
    iconUrl: 'https://avatars.githubusercontent.com/u/316826596?v=4',
    isPublic: true,
    sortOrder: 0,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(targets).values([
    {
      id: nanoid(),
      projectId,
      platform: 'npm',
      identifier: 'dshmarket',
      displayName: 'npm · dshmarket',
      countsTowardTotal: true,
      externalUrl: 'https://www.npmjs.com/package/dshmarket',
      enabled: true,
    },
    {
      id: nanoid(),
      projectId,
      platform: 'npmmirror',
      identifier: 'dshmarket',
      displayName: 'npmmirror · dshmarket',
      countsTowardTotal: true,
      externalUrl: 'https://npmmirror.com/package/dshmarket',
      enabled: true,
    },
    {
      id: nanoid(),
      projectId,
      platform: 'github_release',
      identifier: 'dsh-market/dsh-market',
      displayName: 'GitHub Releases · dsh-market',
      countsTowardTotal: true,
      externalUrl: 'https://github.com/dsh-market/dsh-market/releases',
      enabled: true,
    },
    {
      id: nanoid(),
      projectId,
      platform: 'dsh_market',
      identifier: 'dsh-market/dsh-market',
      displayName: 'dsh-market · dshmarket',
      countsTowardTotal: false,
      externalUrl: 'https://awesome-dsh-plugin.com/p/dsh-market/dsh-market/',
      enabled: true,
    },
  ]);

  const syncResult = await runSync({
    projectId,
    backfill: true,
    triggerType: 'backfill',
  });

  return NextResponse.json({
    project: { id: projectId, slug: 'dsh-market', name: 'dsh-market' },
    syncResult,
  });
}
