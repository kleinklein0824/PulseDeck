import { NextRequest, NextResponse } from 'next/server';
import { nanoid } from 'nanoid';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import { getAdapter } from '@/collectors/registry';
import { isAdminRequest } from '@/lib/auth';

const TargetItemSchema = z.object({
  platform: z.enum(['npm', 'npmmirror', 'github_release', 'dsh_market', 'vscode', 'openvsx']),
  identifier: z.string().trim().min(1).max(200),
  displayName: z.string().trim().min(1).max(160).optional(),
  countsTowardTotal: z.boolean().optional(),
  latestVersion: z.string().optional(),
  externalUrl: z.string().optional(),
  iconUrl: z.string().optional(),
});

const BatchImportSchema = z.object({
  items: z
    .array(
      z.object({
        mode: z.enum(['new', 'append']),
        projectId: z.string().optional(),
        name: z.string().trim().min(1).max(100).optional(),
        slug: z.string().trim().min(1).max(80).optional(),
        description: z.string().max(500).optional(),
        repoUrl: z.string().optional(),
        homepageUrl: z.string().optional(),
        iconUrl: z.string().optional(),
        targets: z.array(TargetItemSchema).min(1),
      })
    )
    .min(1)
    .max(100),
});

function sanitizeSlug(raw?: string): string {
  const cleaned = (raw || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return cleaned || 'project';
}

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();

  const body = await req.json().catch(() => null);
  const parsed = BatchImportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existingProjects = await db.select().from(projects);
  const usedSlugs = new Set(existingProjects.map((p) => p.slug.toLowerCase()));
  const projectById = new Map(existingProjects.map((p) => [p.id, p]));

  const importedProjects: Array<{
    id: string;
    slug: string;
    name: string;
    mode: 'new' | 'append';
    targetsAdded: number;
  }> = [];

  let totalProjectsCreated = 0;
  let totalTargetsAdded = 0;

  for (const item of parsed.data.items) {
    let targetProjectId = '';
    let targetProjectSlug = '';
    let targetProjectName = '';
    let effectiveMode: 'new' | 'append' = item.mode;

    if (item.mode === 'append' && item.projectId && projectById.has(item.projectId)) {
      const proj = projectById.get(item.projectId)!;
      targetProjectId = proj.id;
      targetProjectSlug = proj.slug;
      targetProjectName = proj.name;
    } else {
      effectiveMode = 'new';
      const baseSlug = sanitizeSlug(item.slug || item.name);
      let uniqueSlug = baseSlug;
      let suffix = 2;
      while (usedSlugs.has(uniqueSlug.toLowerCase())) {
        uniqueSlug = `${baseSlug.slice(0, 68)}-${suffix}`;
        suffix++;
      }
      usedSlugs.add(uniqueSlug.toLowerCase());

      targetProjectId = nanoid();
      targetProjectSlug = uniqueSlug;
      targetProjectName = item.name?.trim() || uniqueSlug;
      const now = new Date();

      await db.insert(projects).values({
        id: targetProjectId,
        slug: targetProjectSlug,
        name: targetProjectName,
        description: item.description?.trim() || null,
        repoUrl: item.repoUrl?.trim() || null,
        homepageUrl: item.homepageUrl?.trim() || null,
        iconUrl: item.iconUrl?.trim() || null,
        isPublic: true,
        createdAt: now,
        updatedAt: now,
      });

      totalProjectsCreated++;
    }

    let targetsAdded = 0;
    for (const t of item.targets) {
      const adapter = getAdapter(t.platform);
      const [existingTarget] = await db
        .select({ id: targets.id })
        .from(targets)
        .where(
          and(
            eq(targets.projectId, targetProjectId),
            eq(targets.platform, t.platform),
            eq(targets.identifier, t.identifier)
          )
        )
        .limit(1);

      if (existingTarget) continue;

      await db.insert(targets).values({
        id: nanoid(),
        projectId: targetProjectId,
        platform: t.platform,
        identifier: t.identifier,
        displayName: t.displayName || `${t.platform} · ${t.identifier}`,
        countsTowardTotal: t.countsTowardTotal ?? adapter.defaultCountsTowardTotal,
        latestVersion: t.latestVersion ?? null,
        externalUrl: t.externalUrl ?? null,
        iconUrl: t.iconUrl ?? null,
        enabled: true,
      });
      targetsAdded++;
      totalTargetsAdded++;
    }

    importedProjects.push({
      id: targetProjectId,
      slug: targetProjectSlug,
      name: targetProjectName,
      mode: effectiveMode,
      targetsAdded,
    });
  }

  return NextResponse.json({
    importedProjects,
    totalProjectsCreated,
    totalTargetsAdded,
  });
}
