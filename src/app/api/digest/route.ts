import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { alertRules } from '@/db/schema';
import { sendAlertNotification } from '@/alerts/senders';
import { utcDaysAgo, utcToday } from '@/collectors/delta-engine';
import { getOverviewData } from '@/lib/analytics';
import { canReadPublic, isAdminRequest, isSafeWebhookUrl } from '@/lib/auth';
import { generateMarkdownDigest } from '@/lib/digest';
import { getInsightsData } from '@/lib/insights';

async function buildDigest(projectId?: string, period: '7d' | '30d' = '7d') {
  const days = period === '30d' ? 30 : 7;
  const to = utcDaysAgo(1);
  const from = utcDaysAgo(days);

  const [ov, ins] = await Promise.all([
    getOverviewData({ projectId, from, to }),
    getInsightsData(projectId, 180),
  ]);

  const projectName = ov.selectedProject?.name ?? '全部监控项目聚合';
  const periodLabel = period === '30d' ? '近 30 日' : '本周 (7 日)';
  const markdown = generateMarkdownDigest({
    projectName,
    periodLabel,
    generatedDate: utcToday(),
    kpis: ov.kpis,
    channels: ov.channels,
    releaseImpacts: ov.releaseImpacts,
    annotationImpacts: ins.annotationImpacts,
    weekdayRhythm: ins.weekdayRhythm,
    healthRadar: ins.healthRadar,
  });

  return {
    title: `${projectName} · ${periodLabel}增长复盘简报`,
    markdown,
    generatedAt: Date.now(),
  };
}

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const projectId = sp.get('projectId') || undefined;
  const period = sp.get('period') === '30d' ? '30d' : '7d';

  const result = await buildDigest(projectId, period);
  return NextResponse.json(result);
}

const PushDigestSchema = z.object({
  projectId: z.string().optional(),
  period: z.enum(['7d', '30d']).default('7d'),
  ruleId: z.string().optional(),
  channel: z.enum(['feishu', 'dingtalk', 'discord', 'webhook']).optional(),
  webhookUrl: z.string().url().optional(),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = PushDigestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  let channel = parsed.data.channel ?? 'webhook';
  let destination = parsed.data.webhookUrl ?? '';

  if (parsed.data.ruleId) {
    const [rule] = await db
      .select()
      .from(alertRules)
      .where(eq(alertRules.id, parsed.data.ruleId))
      .limit(1);
    if (!rule) {
      return NextResponse.json({ error: 'Alert rule not found.' }, { status: 404 });
    }
    channel = rule.channel as typeof channel;
    destination = rule.destination;
  }

  if (!destination || !isSafeWebhookUrl(destination)) {
    return NextResponse.json(
      { error: 'Please select an alert rule or provide a safe public webhook URL.' },
      { status: 400 }
    );
  }

  const digest = await buildDigest(parsed.data.projectId, parsed.data.period);
  const sendRes = await sendAlertNotification(channel, destination, {
    ruleName: 'PulseDeck Digest',
    ruleType: 'digest',
    title: digest.title,
    message: digest.markdown,
    triggeredAt: new Date().toISOString(),
  });

  return NextResponse.json(sendRes, { status: sendRes.ok ? 200 : 502 });
}
