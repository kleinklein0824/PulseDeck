import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { targets } from '@/db/schema';
import { getAdapter } from '@/collectors/registry';
import { canReadPublic, isAdminRequest } from '@/lib/auth';

const CreateTargetSchema = z.object({
  projectId: z.string().min(1),
  platform: z.enum(['npm', 'npmmirror', 'github_release', 'dsh_market', 'vscode', 'openvsx']),
  identifier: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(160).optional(),
  countsTowardTotal: z.boolean().optional(),
  externalUrl: z.string().optional(),
  iconUrl: z.string().optional(),
  latestVersion: z.string().optional(),
  enabled: z.boolean().optional().default(true),
});

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  await ensureSchema();
  const projectId = req.nextUrl.searchParams.get('projectId');
  const rows = projectId
    ? await db.select().from(targets).where(eq(targets.projectId, projectId))
    : await db.select().from(targets).orderBy(asc(targets.platform), asc(targets.identifier));
  return NextResponse.json({ targets: rows });
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = CreateTargetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const adapter = getAdapter(data.platform);
  const id = nanoid();

  try {
    await db.insert(targets).values({
      id,
      projectId: data.projectId,
      platform: data.platform,
      identifier: data.identifier,
      displayName: data.displayName || `${data.platform} · ${data.identifier}`,
      countsTowardTotal: data.countsTowardTotal ?? adapter.defaultCountsTowardTotal,
      externalUrl: data.externalUrl ?? null,
      iconUrl: data.iconUrl ?? null,
      latestVersion: data.latestVersion ?? null,
      enabled: data.enabled,
    });
  } catch {
    return NextResponse.json(
      { error: 'Target already exists on this project.' },
      { status: 409 }
    );
  }

  const [created] = await db.select().from(targets).where(eq(targets.id, id)).limit(1);
  return NextResponse.json({ target: created }, { status: 201 });
}
