import { NextRequest, NextResponse } from 'next/server';
import { desc } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { alertDeliveries } from '@/db/schema';
import { isAdminRequest } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();
  const deliveries = await db
    .select()
    .from(alertDeliveries)
    .orderBy(desc(alertDeliveries.sentAt))
    .limit(50);

  return NextResponse.json({
    deliveries: deliveries.map((d) => ({
      ...d,
      sentAtMs: d.sentAt.getTime(),
    })),
  });
}
