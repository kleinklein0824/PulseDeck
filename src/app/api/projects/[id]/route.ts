import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { projects } from '@/db/schema';
import { canReadPublic, isAdminRequest } from '@/lib/auth';

const UpdateProjectSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  repoUrl: z.string().url().nullable().optional().or(z.literal('')),
  homepageUrl: z.string().url().nullable().optional().or(z.literal('')),
  iconUrl: z.string().url().nullable().optional().or(z.literal('')),
  isPublic: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  await ensureSchema();
  const { id } = await context.params;
  const [proj] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  if (!proj) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({ project: proj });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();
  const { id } = await context.params;

  const body = await req.json().catch(() => null);
  const parsed = UpdateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  await db
    .update(projects)
    .set({
      ...parsed.data,
      repoUrl: parsed.data.repoUrl === '' ? null : parsed.data.repoUrl,
      homepageUrl: parsed.data.homepageUrl === '' ? null : parsed.data.homepageUrl,
      iconUrl: parsed.data.iconUrl === '' ? null : parsed.data.iconUrl,
      updatedAt: new Date(),
    })
    .where(eq(projects.id, id));

  const [updated] = await db.select().from(projects).where(eq(projects.id, id)).limit(1);
  if (!updated) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({ project: updated });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();
  const { id } = await context.params;
  await db.delete(projects).where(eq(projects.id, id));
  return NextResponse.json({ deleted: true });
}
