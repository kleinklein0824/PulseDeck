import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { desc, eq, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { growthAnnotations } from '@/db/schema';
import { canReadPublic, isAdminRequest } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  await ensureSchema();
  const projectId = req.nextUrl.searchParams.get('projectId') || undefined;

  const rows = projectId
    ? await db
        .select()
        .from(growthAnnotations)
        .where(
          or(eq(growthAnnotations.projectId, projectId), isNull(growthAnnotations.projectId))
        )
        .orderBy(desc(growthAnnotations.eventDate))
    : await db
        .select()
        .from(growthAnnotations)
        .orderBy(desc(growthAnnotations.eventDate));

  return NextResponse.json({ annotations: rows });
}

const CreateAnnotationSchema = z.object({
  projectId: z.string().nullable().optional(),
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  category: z.enum(['launch', 'article', 'social', 'featured', 'incident']),
  title: z.string().trim().min(1).max(120),
  url: z.string().url().optional().or(z.literal('')),
  notes: z.string().max(400).optional(),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = CreateAnnotationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const id = nanoid();
  await db.insert(growthAnnotations).values({
    id,
    projectId: parsed.data.projectId || null,
    eventDate: parsed.data.eventDate,
    category: parsed.data.category,
    title: parsed.data.title,
    url: parsed.data.url || null,
    notes: parsed.data.notes || null,
  });

  const [created] = await db
    .select()
    .from(growthAnnotations)
    .where(eq(growthAnnotations.id, id))
    .limit(1);

  return NextResponse.json({ annotation: created }, { status: 201 });
}
