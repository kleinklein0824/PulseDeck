import { NextRequest, NextResponse } from 'next/server';
import { utcDaysAgo, utcToday } from '@/collectors/delta-engine';
import { getOverviewData, getTimeseriesData } from '@/lib/analytics';
import { renderShareCardSvg } from '@/lib/share-card-svg';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const theme = req.nextUrl.searchParams.get('theme') === 'light' ? 'light' : 'dark';
  const from = utcDaysAgo(29);
  const to = utcToday();

  const ov = await getOverviewData({
    projectSlug: slug === 'all' ? undefined : slug,
    from,
    to,
  });

  if (slug !== 'all' && !ov.selectedProject) {
    return new NextResponse('Project not found', { status: 404 });
  }

  const ts = await getTimeseriesData({
    projectId: ov.selectedProject?.id,
    from,
    to,
    granularity: 'day',
    mode: 'daily',
  });

  const title = ov.selectedProject?.name ?? 'PulseDeck Portfolio';
  const subtitle = ov.selectedProject
    ? ov.selectedProject.repoUrl?.replace(/^https?:\/\/github\.com\//i, '') || ov.selectedProject.slug
    : `${ov.projects.length} Monitored Projects`;

  const svg = renderShareCardSvg({
    title,
    subtitle,
    totalDownloads: ov.kpis.totalCumulative,
    growth30dPct: ov.kpis.periodGrowthPct,
    stars: ov.kpis.totalStars,
    marketRank: ov.kpis.bestMarketRank,
    sparkline: ts.total,
    channels: ov.channels.map((c) => ({
      label: c.label,
      color: c.color,
      sharePct: c.sharePct,
    })),
    theme,
  });

  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
