import { NextRequest, NextResponse } from 'next/server';
import { and, asc, gte, inArray, lte } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { dailyMetrics, projects, targets } from '@/db/schema';
import { utcDaysAgo, utcToday } from '@/collectors/delta-engine';
import { canReadPublic } from '@/lib/auth';
import { csvEscape } from '@/lib/format';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  await ensureSchema();
  const sp = req.nextUrl.searchParams;
  const projectId = sp.get('projectId') || undefined;
  const from = sp.get('from') || utcDaysAgo(29);
  const to = sp.get('to') || utcToday();
  const format = sp.get('format') === 'json' ? 'json' : 'csv';

  const allProjects = await db.select().from(projects);
  const projectMap = new Map(allProjects.map((p) => [p.id, p]));

  const targetRows = projectId
    ? await db.select().from(targets).where(inArray(targets.projectId, [projectId]))
    : await db.select().from(targets);

  const targetMap = new Map(targetRows.map((t) => [t.id, t]));
  const targetIds = targetRows.map((t) => t.id);

  const rows =
    targetIds.length > 0
      ? await db
          .select()
          .from(dailyMetrics)
          .where(
            and(
              inArray(dailyMetrics.targetId, targetIds),
              gte(dailyMetrics.metricDate, from),
              lte(dailyMetrics.metricDate, to)
            )
          )
          .orderBy(asc(dailyMetrics.metricDate))
      : [];

  const records = rows.map((r) => {
    const t = targetMap.get(r.targetId);
    const p = t ? projectMap.get(t.projectId) : undefined;
    return {
      date: r.metricDate,
      project: p?.name ?? '',
      projectSlug: p?.slug ?? '',
      platform: t?.platform ?? '',
      identifier: t?.identifier ?? '',
      countsTowardTotal: t?.countsTowardTotal ?? true,
      dailyDownloads: r.dailyDownloads,
      cumulativeDownloads: r.cumulativeDownloads ?? 0,
      secondaryDaily: r.secondaryDaily,
      secondaryCumulative: r.secondaryCumulative ?? 0,
      stars: r.stars,
      marketRank: r.marketRank,
      ratingAvg: r.ratingAvg,
      isBaseline: r.isBaseline,
      isInterpolated: r.isInterpolated,
      anomalyFlag: r.anomalyFlag ?? '',
    };
  });

  if (format === 'json') {
    return new NextResponse(JSON.stringify({ range: { from, to }, records }, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="pulsedeck-metrics-${from}-to-${to}.json"`,
      },
    });
  }

  const headers = [
    'date',
    'project',
    'platform',
    'identifier',
    'counts_toward_total',
    'daily_downloads',
    'cumulative_downloads',
    'secondary_daily',
    'secondary_cumulative',
    'stars',
    'market_rank',
    'rating_avg',
    'is_baseline',
    'is_interpolated',
    'anomaly_flag',
  ];

  const lines = [headers.join(',')];
  for (const rec of records) {
    lines.push(
      [
        rec.date,
        rec.project,
        rec.platform,
        rec.identifier,
        rec.countsTowardTotal,
        rec.dailyDownloads,
        rec.cumulativeDownloads,
        rec.secondaryDaily,
        rec.secondaryCumulative,
        rec.stars,
        rec.marketRank,
        rec.ratingAvg,
        rec.isBaseline,
        rec.isInterpolated,
        rec.anomalyFlag,
      ]
        .map(csvEscape)
        .join(',')
    );
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  return new NextResponse(csvContent, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="pulsedeck-metrics-${from}-to-${to}.csv"`,
    },
  });
}
