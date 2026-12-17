import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { alertRules } from '@/db/schema';
import { dispatchAndRecordAlert } from '@/alerts/evaluator';
import { isAdminRequest } from '@/lib/auth';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();
  const { id } = await context.params;
  const [rule] = await db.select().from(alertRules).where(eq(alertRules.id, id)).limit(1);
  if (!rule) {
    return NextResponse.json({ error: 'Alert rule not found.' }, { status: 404 });
  }

  const result = await dispatchAndRecordAlert(rule, {
    ruleName: rule.name,
    ruleType: rule.ruleType,
    title: `PulseDeck Test Notification (${rule.name})`,
    message: `This is a test webhook delivery for rule "${rule.name}" (${rule.ruleType}, threshold: ${rule.thresholdValue}).`,
    triggeredAt: new Date().toISOString(),
  });

  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
