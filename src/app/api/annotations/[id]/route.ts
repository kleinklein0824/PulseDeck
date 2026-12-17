import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { growthAnnotations } from '@/db/schema';
import { isAdminRequest } from '@/lib/auth';

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();
  const { id } = await context.params;
  await db.delete(growthAnnotations).where(eq(growthAnnotations.id, id));
  return NextResponse.json({ deleted: true });
}
