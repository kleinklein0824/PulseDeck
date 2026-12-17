import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { alertRules } from '@/db/schema';
import { isAdminRequest, isSafeWebhookUrl, maskDestination } from '@/lib/auth';

const CreateAlertSchema = z.object({
  projectId: z.string().nullable().optional(),
  targetId: z.string().nullable().optional(),
  name: z.string().trim().min(1).max(100),
  ruleType: z.enum(['milestone', 'spike', 'drop', 'sync_failure']),
  thresholdValue: z.number().positive(),
  channel: z.enum(['feishu', 'dingtalk', 'discord', 'webhook', 'email']),
  destination: z.string().trim().min(3).max(500),
  cooldownHours: z.number().int().min(1).max(720).optional().default(24),
  enabled: z.boolean().optional().default(true),
});

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const rows = await db.select().from(alertRules).orderBy(desc(alertRules.createdAt));
  return NextResponse.json({
    rules: rows.map((r) => ({
      ...r,
      destinationMasked: maskDestination(r.destination),
      destination: undefined,
      lastTriggeredAtMs: r.lastTriggeredAt?.getTime() ?? null,
    })),
  });
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = CreateAlertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  if (data.channel !== 'email' && !isSafeWebhookUrl(data.destination)) {
    return NextResponse.json(
      { error: 'Unsafe or invalid webhook URL (private IPs and localhost are blocked).' },
      { status: 400 }
    );
  }

  const id = nanoid();
  await db.insert(alertRules).values({
    id,
    projectId: data.projectId || null,
    targetId: data.targetId || null,
    name: data.name,
    ruleType: data.ruleType,
    thresholdValue: data.thresholdValue,
    channel: data.channel,
    destination: data.destination,
    cooldownHours: data.cooldownHours,
    enabled: data.enabled,
  });

  const [created] = await db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1);
  return NextResponse.json(
    {
      rule: {
        ...created,
        destinationMasked: maskDestination(created.destination),
        destination: undefined,
      },
    },
    { status: 201 }
  );
}
