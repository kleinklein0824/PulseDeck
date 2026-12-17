import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { syncLogs, targets } from '@/db/schema';
import { isAdminRequest } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const sp = req.nextUrl.searchParams;
  const status = sp.get('status') || undefined;
  const targetId = sp.get('targetId') || undefined;
  const limit = Math.min(200, Math.max(10, Number(sp.get('limit') || 60)));

  const conditions = [];
  if (status) conditions.push(eq(syncLogs.status, status));
  if (targetId) conditions.push(eq(syncLogs.targetId, targetId));

  const logs =
    conditions.length > 0
      ? await db
          .select()
          .from(syncLogs)
          .where(and(...conditions))
          .orderBy(desc(syncLogs.startedAt))
          .limit(limit)
      : await db
          .select()
          .from(syncLogs)
          .orderBy(desc(syncLogs.startedAt))
          .limit(limit);

  const allTargets = await db.select().from(targets);
  const targetMap = new Map(allTargets.map((t) => [t.id, t]));

  const enriched = logs.map((l) => {
    const t = l.targetId ? targetMap.get(l.targetId) : undefined;
    return {
      ...l,
      targetDisplayName: t?.displayName ?? l.platform ?? 'Unknown',
      targetIdentifier: t?.identifier ?? null,
      startedAtMs: l.startedAt.getTime(),
      finishedAtMs: l.finishedAt?.getTime() ?? null,
    };
  });

  return NextResponse.json({ logs: enriched });
}
