import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { asc, eq, gte } from 'drizzle-orm';
import { z } from 'zod';
import { utcDaysAgo } from '@/collectors/delta-engine';
import { normalizeGitHubRepoSlug } from '@/collectors/github-client';
import { getAdapter } from '@/collectors/registry';
import type { PlatformType } from '@/collectors/types';
import { db, ensureSchema } from '@/db';
import { dailyMetrics, projects, starSnapshots, targets } from '@/db/schema';
import { deduplicateAndSumRepoStars, type RepoStarInput } from '@/lib/analytics';
import { canReadPublic, isAdminRequest } from '@/lib/auth';
import {
  computeCompositeInfluenceScore,
  inferProjectObjectType,
} from '@/lib/project-ranking';

const CreateProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9-]+$/),
  description: z.string().max(500).optional(),
  repoUrl: z.string().url().optional().or(z.literal('')),
  homepageUrl: z.string().url().optional().or(z.literal('')),
  iconUrl: z.string().url().optional().or(z.literal('')),
  isPublic: z.boolean().optional().default(true),
  targets: z
    .array(
      z.object({
        platform: z.enum(['npm', 'npmmirror', 'github_release', 'dsh_market', 'vscode', 'openvsx']),
        identifier: z.string().trim().min(1),
        displayName: z.string().trim().min(1).optional(),
        countsTowardTotal: z.boolean().optional(),
        externalUrl: z.string().optional(),
        iconUrl: z.string().optional(),
        latestVersion: z.string().optional(),
      })
    )
    .optional(),
});

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  await ensureSchema();

  const [allProjects, allTargets, allStars, recent7dMetrics] = await Promise.all([
    db.select().from(projects).orderBy(asc(projects.sortOrder), asc(projects.name)),
    db.select().from(targets),
    db.select().from(starSnapshots).orderBy(asc(starSnapshots.metricDate)),
    db
      .select({
        targetId: dailyMetrics.targetId,
        dailyDownloads: dailyMetrics.dailyDownloads,
      })
      .from(dailyMetrics)
      .where(gte(dailyMetrics.metricDate, utcDaysAgo(6))),
  ]);

  const latestStarByRepo = new Map<string, typeof starSnapshots.$inferSelect>();
  for (const s of allStars) {
    latestStarByRepo.set(s.repoSlug, s);
  }

  const last7dByTarget = new Map<string, number>();
  for (const m of recent7dMetrics) {
    last7dByTarget.set(m.targetId, (last7dByTarget.get(m.targetId) ?? 0) + m.dailyDownloads);
  }

  const grouped = allProjects.map((p) => {
    const pTargets = allTargets.filter((t) => t.projectId === p.id);
    const totalCumulative = pTargets
      .filter((t) => t.countsTowardTotal)
      .reduce((s, t) => s + (t.latestCumulative ?? 0), 0);
    const last7dDownloads = pTargets
      .filter((t) => t.countsTowardTotal)
      .reduce((s, t) => s + (last7dByTarget.get(t.id) ?? 0), 0);

    const distinctPlatforms = Array.from(
      new Set(pTargets.map((t) => t.platform as PlatformType))
    );
    const primaryObjectType = inferProjectObjectType(distinctPlatforms);

    const starInputs: RepoStarInput[] = [];
    const repoSlugs = new Set<string>();
    if (p.repoUrl?.includes('github.com/')) {
      try {
        repoSlugs.add(normalizeGitHubRepoSlug(p.repoUrl).toLowerCase());
      } catch {
        // ignore
      }
    }
    for (const t of pTargets) {
      if (
        (t.platform === 'github_release' || t.platform === 'dsh_market') &&
        t.identifier.includes('/')
      ) {
        repoSlugs.add(t.identifier.toLowerCase());
      }
      if (
        (t.platform === 'github_release' || t.platform === 'dsh_market') &&
        t.latestStars !== null
      ) {
        starInputs.push({
          repoSlug: t.identifier.toLowerCase(),
          stars: t.latestStars,
          source: t.platform === 'github_release' ? 'github_api' : 'dsh_catalog',
        });
      }
    }

    let forks = 0;
    for (const slug of repoSlugs) {
      const snap = latestStarByRepo.get(slug);
      if (snap) {
        starInputs.push({
          repoSlug: slug,
          stars: snap.stars,
          source: snap.source === 'dsh_catalog' ? 'dsh_catalog' : 'github_api',
        });
        forks += snap.forks ?? 0;
      }
    }

    const stars = deduplicateAndSumRepoStars(starInputs).totalStars;
    const { score, grade } = computeCompositeInfluenceScore({
      totalCumulative,
      last7dDownloads,
      stars,
      platformCount: distinctPlatforms.length,
    });

    return {
      ...p,
      isPinned: p.sortOrder < 0,
      totalCumulative,
      last7dDownloads,
      stars,
      forks,
      platforms: distinctPlatforms,
      primaryObjectType,
      targetCount: pTargets.length,
      compositeScore: score,
      grade,
      targets: pTargets,
    };
  });

  return NextResponse.json({ projects: grouped });
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = CreateProjectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const [existing] = await db
    .select()
    .from(projects)
    .where(eq(projects.slug, data.slug))
    .limit(1);

  if (existing) {
    return NextResponse.json(
      { error: `Project slug "${data.slug}" already exists.` },
      { status: 409 }
    );
  }

  const projectId = nanoid();
  const now = new Date();

  await db.insert(projects).values({
    id: projectId,
    slug: data.slug,
    name: data.name,
    description: data.description || null,
    repoUrl: data.repoUrl || null,
    homepageUrl: data.homepageUrl || null,
    iconUrl: data.iconUrl || null,
    isPublic: data.isPublic,
    createdAt: now,
    updatedAt: now,
  });

  const createdTargets: Array<typeof targets.$inferSelect> = [];
  for (const t of data.targets ?? []) {
    const adapter = getAdapter(t.platform);
    const tId = nanoid();
    const row = {
      id: tId,
      projectId,
      platform: t.platform,
      identifier: t.identifier,
      displayName: t.displayName || `${t.platform} · ${t.identifier}`,
      countsTowardTotal: t.countsTowardTotal ?? adapter.defaultCountsTowardTotal,
      externalUrl: t.externalUrl ?? null,
      iconUrl: t.iconUrl ?? null,
      latestVersion: t.latestVersion ?? null,
      enabled: true,
    };
    await db.insert(targets).values(row).onConflictDoNothing();
    const [inserted] = await db.select().from(targets).where(eq(targets.id, tId)).limit(1);
    if (inserted) createdTargets.push(inserted);
  }

  const [createdProject] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);

  return NextResponse.json(
    { project: createdProject, targets: createdTargets },
    { status: 201 }
  );
}
