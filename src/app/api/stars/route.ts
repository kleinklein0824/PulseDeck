import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import { normalizeGitHubRepoSlug } from '@/collectors/github-client';
import { syncRepoStarHistory } from '@/collectors/star-history';
import { getStarHistoryData } from '@/lib/analytics';
import { canReadPublic, isAdminRequest } from '@/lib/auth';
import { getEffectiveGithubToken } from '@/lib/settings';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const projectId = req.nextUrl.searchParams.get('projectId') || undefined;
  const data = await getStarHistoryData(projectId);
  return NextResponse.json(data);
}

const SyncStarsSchema = z.object({
  projectId: z.string().optional(),
  repoSlug: z.string().optional(),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }
  await ensureSchema();
  const body = await req.json().catch(() => ({}));
  const parsed = SyncStarsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 });
  }

  const repos = new Set<string>();
  if (parsed.data.repoSlug) {
    repos.add(normalizeGitHubRepoSlug(parsed.data.repoSlug).toLowerCase());
  } else {
    const projectRows = parsed.data.projectId
      ? await db.select().from(projects).where(eq(projects.id, parsed.data.projectId))
      : await db.select().from(projects);
    const targetRows = parsed.data.projectId
      ? await db.select().from(targets).where(eq(targets.projectId, parsed.data.projectId))
      : await db.select().from(targets);

    for (const p of projectRows) {
      if (p.repoUrl?.includes('github.com/')) {
        try {
          repos.add(normalizeGitHubRepoSlug(p.repoUrl).toLowerCase());
        } catch {
          // ignore
        }
      }
    }
    for (const t of targetRows) {
      if (t.platform === 'github_release' && t.identifier.includes('/')) {
        repos.add(t.identifier.toLowerCase());
      }
    }
  }

  const token = await getEffectiveGithubToken();
  const results = [];
  for (const slug of repos) {
    try {
      const res = await syncRepoStarHistory(slug, { githubToken: token });
      results.push({ ...res, ok: true });
    } catch (err) {
      results.push({
        repoSlug: slug,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return NextResponse.json({ synced: results });
}
