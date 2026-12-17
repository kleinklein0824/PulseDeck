import { nanoid } from 'nanoid';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { alertDeliveries, alertRules, dailyMetrics, syncLogs, targets } from '@/db/schema';
import { formatNumber } from '@/lib/format';
import { sendAlertNotification, type AlertPayload } from './senders';

export async function dispatchAndRecordAlert(
  rule: typeof alertRules.$inferSelect,
  payload: AlertPayload,
  triggeredValue?: number
) {
  const result = await sendAlertNotification(rule.channel, rule.destination, payload);

  await db.insert(alertDeliveries).values({
    id: nanoid(),
    ruleId: rule.id,
    status: result.ok ? 'sent' : 'failed',
    payloadSummary: `${payload.title}: ${payload.message}`,
    responseCode: result.statusCode ?? null,
    errorMessage: result.error ?? null,
    sentAt: new Date(),
  });

  if (result.ok) {
    await db
      .update(alertRules)
      .set({
        lastTriggeredAt: new Date(),
        lastTriggeredValue: triggeredValue ?? rule.lastTriggeredValue,
      })
      .where(eq(alertRules.id, rule.id));
  }

  return result;
}

export async function evaluateAlerts(): Promise<number> {
  const rules = await db
    .select()
    .from(alertRules)
    .where(eq(alertRules.enabled, true));

  if (rules.length === 0) return 0;

  let triggeredCount = 0;
  const nowMs = Date.now();

  for (const rule of rules) {
    if (
      rule.lastTriggeredAt &&
      nowMs - rule.lastTriggeredAt.getTime() < rule.cooldownHours * 3600 * 1000
    ) {
      continue;
    }

    const scopeTargets = rule.targetId
      ? await db.select().from(targets).where(eq(targets.id, rule.targetId))
      : rule.projectId
        ? await db
            .select()
            .from(targets)
            .where(and(eq(targets.projectId, rule.projectId), eq(targets.enabled, true)))
        : await db.select().from(targets).where(eq(targets.enabled, true));

    if (scopeTargets.length === 0) continue;

    const countableTargets = scopeTargets.filter((t) => t.countsTowardTotal);
    const activeTargets = countableTargets.length > 0 ? countableTargets : scopeTargets;
    const targetIds = activeTargets.map((t) => t.id);

    if (rule.ruleType === 'milestone') {
      const total = activeTargets.reduce((sum, t) => sum + (t.latestCumulative ?? 0), 0);
      if (
        total >= rule.thresholdValue &&
        (rule.lastTriggeredValue === null || rule.lastTriggeredValue < rule.thresholdValue)
      ) {
        await dispatchAndRecordAlert(
          rule,
          {
            ruleName: rule.name,
            ruleType: rule.ruleType,
            title: `Milestone Reached: ${formatNumber(rule.thresholdValue)}+ Downloads`,
            message: `Current cumulative downloads reached ${formatNumber(total)} (threshold: ${formatNumber(rule.thresholdValue)}).`,
            value: total,
            triggeredAt: new Date().toISOString(),
          },
          total
        );
        triggeredCount++;
      }
      continue;
    }

    if (rule.ruleType === 'sync_failure') {
      const recentLogs = await db
        .select()
        .from(syncLogs)
        .where(inArray(syncLogs.targetId, targetIds))
        .orderBy(desc(syncLogs.startedAt))
        .limit(20);

      let consecutiveFailures = 0;
      for (const log of recentLogs) {
        if (log.status === 'failed') consecutiveFailures++;
        else break;
      }

      if (consecutiveFailures >= rule.thresholdValue) {
        await dispatchAndRecordAlert(
          rule,
          {
            ruleName: rule.name,
            ruleType: rule.ruleType,
            title: `Sync Failure Alert (${consecutiveFailures} consecutive errors)`,
            message: `Detected ${consecutiveFailures} consecutive sync failures. Latest error: ${recentLogs[0]?.errorMessage ?? 'Unknown'}`,
            value: consecutiveFailures,
            triggeredAt: new Date().toISOString(),
          },
          consecutiveFailures
        );
        triggeredCount++;
      }
      continue;
    }

    if (rule.ruleType === 'spike' || rule.ruleType === 'drop') {
      const rows = await db
        .select()
        .from(dailyMetrics)
        .where(inArray(dailyMetrics.targetId, targetIds))
        .orderBy(desc(dailyMetrics.metricDate))
        .limit(targetIds.length * 10);

      const byDate = new Map<string, number>();
      for (const row of rows) {
        if (row.isBaseline) continue;
        byDate.set(row.metricDate, (byDate.get(row.metricDate) ?? 0) + row.dailyDownloads);
      }

      const sortedDates = Array.from(byDate.keys()).sort();
      if (sortedDates.length < 4) continue;

      const latestDate = sortedDates[sortedDates.length - 1];
      const latestVal = byDate.get(latestDate) ?? 0;
      const prevDates = sortedDates.slice(-8, -1);
      if (prevDates.length === 0) continue;

      const avgPrev =
        prevDates.reduce((s, d) => s + (byDate.get(d) ?? 0), 0) / prevDates.length;

      if (avgPrev < 10) continue;

      const pctChange = ((latestVal - avgPrev) / avgPrev) * 100;

      if (rule.ruleType === 'spike' && pctChange >= rule.thresholdValue) {
        await dispatchAndRecordAlert(
          rule,
          {
            ruleName: rule.name,
            ruleType: rule.ruleType,
            title: `Download Spike (+${pctChange.toFixed(1)}% vs 7d avg)`,
            message: `${latestDate} recorded ${formatNumber(latestVal)} downloads vs 7-day avg ${formatNumber(avgPrev)}.`,
            value: latestVal,
            triggeredAt: new Date().toISOString(),
          },
          latestVal
        );
        triggeredCount++;
      } else if (rule.ruleType === 'drop' && -pctChange >= rule.thresholdValue) {
        await dispatchAndRecordAlert(
          rule,
          {
            ruleName: rule.name,
            ruleType: rule.ruleType,
            title: `Download Drop (${pctChange.toFixed(1)}% vs 7d avg)`,
            message: `${latestDate} dropped to ${formatNumber(latestVal)} downloads vs 7-day avg ${formatNumber(avgPrev)}.`,
            value: latestVal,
            triggeredAt: new Date().toISOString(),
          },
          latestVal
        );
        triggeredCount++;
      }
    }
  }

  return triggeredCount;
}
