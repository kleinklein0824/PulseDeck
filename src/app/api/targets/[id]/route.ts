import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { targets } from '@/db/schema';
import { isAdminRequest } from '@/lib/auth';

const UpdateTargetSchema = z.object({
  displayName: z.string().trim().min(1).max(160).optional(),
  countsTowardTotal: z.boolean().optional(),
  enabled: z.boolean().optional(),
  configJson: z.string().nullable().optional(),
});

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
  const parsed = UpdateTargetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  await db
    .update(targets)
    .set({
      ...parsed.data,
      updatedAt: new Date(),
    })
    .where(eq(targets.id, id));

  const [updated] = await db.select().from(targets).where(eq(targets.id, id)).limit(1);
  if (!updated) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({ target: updated });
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
  await db.delete(targets).where(eq(targets.id, id));
  return NextResponse.json({ deleted: true });
}
