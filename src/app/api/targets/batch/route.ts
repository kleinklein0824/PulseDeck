import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import { getAdapter } from '@/collectors/registry';
import { isAdminRequest } from '@/lib/auth';

const BatchTargetsSchema = z.object({
  projectId: z.string().min(1),
  targets: z
    .array(
      z.object({
        platform: z.enum(['npm', 'npmmirror', 'github_release', 'dsh_market', 'vscode', 'openvsx']),
        identifier: z.string().trim().min(1).max(200),
        displayName: z.string().trim().min(1).max(160).optional(),
        countsTowardTotal: z.boolean().optional(),
        latestVersion: z.string().optional(),
        externalUrl: z.string().optional(),
        iconUrl: z.string().optional(),
      })
    )
    .min(1),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = BatchTargetsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const [proj] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, parsed.data.projectId))
    .limit(1);

  if (!proj) {
    return NextResponse.json({ error: 'Project not found.' }, { status: 404 });
  }

  const addedTargets: Array<typeof targets.$inferSelect> = [];
  for (const item of parsed.data.targets) {
    const adapter = getAdapter(item.platform);
    const [existing] = await db
      .select()
      .from(targets)
      .where(
        and(
          eq(targets.projectId, proj.id),
          eq(targets.platform, item.platform),
          eq(targets.identifier, item.identifier)
        )
      )
      .limit(1);

    if (existing) continue;

    const id = nanoid();
    await db.insert(targets).values({
      id,
      projectId: proj.id,
      platform: item.platform,
      identifier: item.identifier,
      displayName: item.displayName || `${item.platform} · ${item.identifier}`,
      countsTowardTotal: item.countsTowardTotal ?? adapter.defaultCountsTowardTotal,
      latestVersion: item.latestVersion ?? null,
      externalUrl: item.externalUrl ?? null,
      iconUrl: item.iconUrl ?? null,
      enabled: true,
    });

    const [inserted] = await db.select().from(targets).where(eq(targets.id, id)).limit(1);
    if (inserted) addedTargets.push(inserted);
  }

  return NextResponse.json({
    project: proj,
    addedCount: addedTargets.length,
    addedTargets,
  });
}
