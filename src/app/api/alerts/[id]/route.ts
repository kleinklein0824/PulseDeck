import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { alertRules } from '@/db/schema';
import { isAdminRequest, maskDestination } from '@/lib/auth';

const UpdateAlertSchema = z.object({
  enabled: z.boolean().optional(),
  thresholdValue: z.number().positive().optional(),
  cooldownHours: z.number().int().min(1).max(720).optional(),
  name: z.string().trim().min(1).max(100).optional(),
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
  const parsed = UpdateAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed' }, { status: 400 });
  }

  await db.update(alertRules).set(parsed.data).where(eq(alertRules.id, id));
  const [updated] = await db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1);
  if (!updated) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  return NextResponse.json({
    rule: {
      ...updated,
      destinationMasked: maskDestination(updated.destination),
      destination: undefined,
    },
  });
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
  await db.delete(alertRules).where(eq(alertRules.id, id));
  return NextResponse.json({ deleted: true });
}
