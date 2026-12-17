import { NextRequest, NextResponse } from 'next/server';
import { getOverviewData } from '@/lib/analytics';
import { renderBadgeSvg } from '@/lib/badge-svg';
import { utcDaysAgo, utcToday } from '@/collectors/delta-engine';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug } = await context.params;
  const sp = req.nextUrl.searchParams;
  const metric = sp.get('metric') || 'total';
  const style = sp.get('style') === 'for-the-badge' ? 'for-the-badge' : 'flat';
  const color = sp.get('color') || '#10B981';

  const data = await getOverviewData({
    projectSlug: slug === 'all' ? undefined : slug,
    from: utcDaysAgo(29),
    to: utcToday(),
  });

  if (slug !== 'all' && !data.selectedProject) {
    const svg = renderBadgeSvg({
      label: sp.get('label') || slug,
      value: 'not found',
      color: '#EF4444',
      style,
    });
    return new NextResponse(svg, {
      status: 404,
      headers: {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'public, max-age=60',
      },
    });
  }

  let value: number = data.kpis.totalCumulative;
  let defaultLabel = `${data.selectedProject?.name ?? 'downloads'} total`;

  if (metric === '30d') {
    value = data.kpis.last30dDownloads;
    defaultLabel = `${data.selectedProject?.name ?? 'downloads'} 30d`;
  } else if (metric === '7d') {
    value = data.kpis.last7dDownloads;
    defaultLabel = `${data.selectedProject?.name ?? 'downloads'} 7d`;
  } else if (metric === 'today') {
    value = data.kpis.latestDayDownloads;
    defaultLabel = `${data.selectedProject?.name ?? 'downloads'} today`;
  }

  const svg = renderBadgeSvg({
    label: sp.get('label') || defaultLabel,
    value,
    color,
    style,
  });

  return new NextResponse(svg, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
