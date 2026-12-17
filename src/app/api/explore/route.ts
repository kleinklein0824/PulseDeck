import { NextRequest, NextResponse } from 'next/server';
import { db, ensureSchema } from '@/db';
import { projects, targets } from '@/db/schema';
import { loadDshMarketCatalog } from '@/collectors/catalog-cache';
import { canReadPublic } from '@/lib/auth';

export async function GET(req: NextRequest) {
  if (!canReadPublic(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  await ensureSchema();

  const sp = req.nextUrl.searchParams;
  const q = (sp.get('q') || '').trim().toLowerCase();
  const category = (sp.get('category') || '').trim().toLowerCase();
  const sort = sp.get('sort') || 'downloads';
  const limit = Math.min(100, Math.max(10, Number(sp.get('limit') || 50)));

  const catalog = await loadDshMarketCatalog({});
  const allTargets = await db.select().from(targets);
  const allProjects = await db.select().from(projects);
  const projectById = new Map(allProjects.map((p) => [p.id, p]));

  const monitoredByRepo = new Map<string, string>();
  const monitoredByNpm = new Map<string, string>();
  for (const t of allTargets) {
    const slug = projectById.get(t.projectId)?.slug;
    if (!slug) continue;
    if (t.platform === 'github_release' || t.platform === 'dsh_market') {
      monitoredByRepo.set(t.identifier.toLowerCase(), slug);
    }
    if (t.platform === 'npm' || t.platform === 'npmmirror') {
      monitoredByNpm.set(t.identifier.toLowerCase(), slug);
    }
  }

  const allEntries = Array.from(catalog.byRepo.values());
  const categoryCounts = new Map<string, number>();
  for (const entry of allEntries) {
    if (entry.category) {
      categoryCounts.set(entry.category, (categoryCounts.get(entry.category) ?? 0) + 1);
    }
  }

  const filtered = allEntries.filter((e) => {
    if (category && (e.category ?? '').toLowerCase() !== category) return false;
    if (!q) return true;
    return (
      e.name.toLowerCase().includes(q) ||
      e.repoKey.includes(q) ||
      (e.npm?.toLowerCase().includes(q) ?? false) ||
      (e.description?.toLowerCase().includes(q) ?? false)
    );
  });

  filtered.sort((a, b) => {
    if (sort === 'stars') {
      return (b.stars ?? -1) - (a.stars ?? -1);
    }
    if (sort === 'mirror_share') {
      const ratioA =
        a.downloads && a.downloads > 0 && a.downloadsNpmmirror !== null
          ? a.downloadsNpmmirror / a.downloads
          : -1;
      const ratioB =
        b.downloads && b.downloads > 0 && b.downloadsNpmmirror !== null
          ? b.downloadsNpmmirror / b.downloads
          : -1;
      return ratioB - ratioA;
    }
    return (b.downloads ?? -1) - (a.downloads ?? -1);
  });

  const items = filtered.slice(0, limit).map((e) => {
    const monitoredProjectSlug =
      monitoredByRepo.get(e.repoKey) ??
      (e.npm ? monitoredByNpm.get(e.npm.toLowerCase()) : undefined) ??
      null;
    const mirrorSharePct =
      e.downloads && e.downloads > 0 && e.downloadsNpmmirror !== null
        ? Number(((e.downloadsNpmmirror / e.downloads) * 100).toFixed(1))
        : null;

    return {
      ...e,
      mirrorSharePct,
      monitoredProjectSlug,
    };
  });

  const categories = Array.from(categoryCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));

  return NextResponse.json({
    totalCatalogEntries: catalog.totalEntries,
    matchedCount: filtered.length,
    fetchedAt: catalog.fetchedAt,
    categories,
    items,
  });
}
