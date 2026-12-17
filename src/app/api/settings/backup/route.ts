import { NextRequest, NextResponse } from 'next/server';
import { db, ensureSchema } from '@/db';
import {
  alertRules,
  dailyMetrics,
  projects,
  releaseEvents,
  starSnapshots,
  targets,
} from '@/db/schema';
import { isAdminRequest } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const [proj, targ, metrics, releases, stars, alerts] = await Promise.all([
    db.select().from(projects),
    db.select().from(targets),
    db.select().from(dailyMetrics),
    db.select().from(releaseEvents),
    db.select().from(starSnapshots),
    db.select().from(alertRules),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    version: '0.2.0',
    projects: proj,
    targets: targ,
    dailyMetrics: metrics,
    releaseEvents: releases,
    starSnapshots: stars,
    // Omit secret webhook destinations in backup? Keep masked or raw for local admin backup
    alertRules: alerts,
  };

  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="pulsedeck-backup-${day}.json"`,
    },
  });
}
