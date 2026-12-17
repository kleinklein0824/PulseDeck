import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { projects } from '@/db/schema';
import { getOverviewData, getTimeseriesData } from '@/lib/analytics';
import { utcDaysAgo, utcToday } from '@/collectors/delta-engine';
import { DashboardClient } from '@/components/dashboard/DashboardClient';
import { StarHistoryChart } from '@/components/projects/StarHistoryChart';
import { VersionMigrationChart } from '@/components/projects/VersionMigrationChart';

export const dynamic = 'force-dynamic';

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await ensureSchema();
  const { slug } = await params;

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.slug, slug))
    .limit(1);

  if (!project) {
    notFound();
  }

  const [ts, ov] = await Promise.all([
    getTimeseriesData({
      projectId: project.id,
      from: utcDaysAgo(29),
      to: utcToday(),
      granularity: 'day',
    }),
    getOverviewData({
      projectId: project.id,
      from: utcDaysAgo(29),
      to: utcToday(),
    }),
  ]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs text-[var(--fg-muted)] hover:text-[var(--fg)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回总盘</span>
            </Link>
            <span className="text-[var(--border)]">/</span>
            <h1 className="text-base font-semibold">{project.name}</h1>
            <span className="text-xs font-mono text-[var(--fg-muted)]">({project.slug})</span>
          </div>
          {project.description && (
            <p className="text-xs text-[var(--fg-muted)] max-w-3xl">{project.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs shrink-0">
          {project.repoUrl && (
            <a
              href={project.repoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--border)] hover:bg-[var(--surface-muted)]"
            >
              <span>GitHub</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
          <Link
            href={`/badges?slug=${encodeURIComponent(project.slug)}`}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-brand-border bg-brand-soft text-brand-text"
          >
            <span>生成 README 徽章</span>
          </Link>
        </div>
      </div>

      <DashboardClient initialProjectId={project.id} />

      <StarHistoryChart
        projectId={project.id}
        totalDownloads={ov.kpis.totalCumulative}
      />

      <VersionMigrationChart breakdown={ts.versionBreakdown} />
    </div>
  );
}
