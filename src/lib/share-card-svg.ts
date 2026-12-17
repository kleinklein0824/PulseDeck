import { formatCompactNumber, formatPct } from './format';

export interface ShareCardChannel {
  label: string;
  color: string;
  sharePct: number;
}

export interface ShareCardInput {
  title: string;
  subtitle: string;
  totalDownloads: number;
  growth30dPct: number | null;
  stars: number;
  marketRank: number | null;
  sparkline: number[];
  channels: ShareCardChannel[];
  theme?: 'dark' | 'light';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSparklinePaths(values: number[], x: number, y: number, w: number, h: number) {
  const pts = values.length > 0 ? values : [0, 0];
  const max = Math.max(...pts, 1);
  const min = Math.min(...pts, 0);
  const span = max - min || 1;

  const coords = pts.map((v, i) => {
    const px = pts.length === 1 ? x + w / 2 : x + (i / (pts.length - 1)) * w;
    const py = y + h - ((v - min) / span) * h;
    return `${px.toFixed(1)},${py.toFixed(1)}`;
  });

  const line = `M ${coords.join(' L ')}`;
  const area = `${line} L ${(x + w).toFixed(1)},${(y + h).toFixed(1)} L ${x.toFixed(1)},${(y + h).toFixed(1)} Z`;
  return { line, area };
}

export function renderShareCardSvg(input: ShareCardInput): string {
  const isDark = input.theme !== 'light';
  const bg = isDark ? '#09090B' : '#FAFAFA';
  const cardBg = isDark ? '#111113' : '#FFFFFF';
  const border = isDark ? '#27272A' : '#E4E4E7';
  const fg = isDark ? '#FAFAFA' : '#09090B';
  const muted = isDark ? '#A1A1AA' : '#52525B';

  const title = escapeXml(input.title.slice(0, 32));
  const subtitle = escapeXml(input.subtitle.slice(0, 48));
  const totalStr = escapeXml(formatCompactNumber(input.totalDownloads));
  const growthStr =
    input.growth30dPct !== null ? escapeXml(`${formatPct(input.growth30dPct)} 30d`) : 'Live';
  const growthColor =
    input.growth30dPct === null ? '#10B981' : input.growth30dPct >= 0 ? '#10B981' : '#EF4444';

  const starsStr = escapeXml(formatCompactNumber(input.stars));
  const rankStr = input.marketRank !== null ? `#${input.marketRank}` : '—';

  const { line, area } = buildSparklinePaths(input.sparkline, 340, 86, 268, 84);

  // Stacked channel bar (width 576)
  let barCursor = 32;
  const barWidth = 576;
  const barSegments = input.channels
    .filter((c) => c.sharePct > 0)
    .slice(0, 5)
    .map((c) => {
      const segW = Math.max(4, (c.sharePct / 100) * barWidth);
      const rect = `<rect x="${barCursor.toFixed(1)}" y="198" width="${segW.toFixed(1)}" height="7" fill="${escapeXml(c.color)}"/>`;
      barCursor += segW;
      return rect;
    })
    .join('\n    ');

  const legendItems = input.channels
    .slice(0, 4)
    .map((c, idx) => {
      const lx = 32 + idx * 145;
      return `<g transform="translate(${lx}, 221)">
        <circle cx="4" cy="-3.5" r="3.5" fill="${escapeXml(c.color)}"/>
        <text x="12" y="0" fill="${muted}" font-size="10.5" font-family="Inter,Segoe UI,sans-serif">${escapeXml(c.label)} ${c.sharePct}%</text>
      </g>`;
    })
    .join('\n    ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240" viewBox="0 0 640 240" role="img" aria-label="${title} analytics card">
  <defs>
    <linearGradient id="pdArea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#10B981" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#10B981" stop-opacity="0.02"/>
    </linearGradient>
    <clipPath id="barClip">
      <rect x="32" y="198" width="576" height="7" rx="3.5"/>
    </clipPath>
  </defs>
  <rect width="640" height="240" rx="14" fill="${bg}"/>
  <rect x="8" y="8" width="624" height="224" rx="12" fill="${cardBg}" stroke="${border}" stroke-width="1"/>

  <!-- Header -->
  <text x="32" y="42" fill="${fg}" font-size="18" font-weight="700" font-family="Inter,Segoe UI,sans-serif">${title}</text>
  <text x="32" y="61" fill="${muted}" font-size="11.5" font-family="JetBrains Mono,Consolas,monospace">${subtitle}</text>

  <rect x="498" y="26" width="110" height="22" rx="11" fill="#10B981" fill-opacity="0.14" stroke="#10B981" stroke-opacity="0.35"/>
  <text x="553" y="40.5" text-anchor="middle" fill="#10B981" font-size="10.5" font-weight="600" font-family="JetBrains Mono,Consolas,monospace">PulseDeck Live</text>

  <!-- Primary KPIs -->
  <text x="32" y="96" fill="${muted}" font-size="11" font-family="Inter,Segoe UI,sans-serif">TOTAL DOWNLOADS</text>
  <text x="32" y="132" fill="${fg}" font-size="34" font-weight="700" font-family="JetBrains Mono,Consolas,monospace">${totalStr}</text>
  <text x="32" y="156" fill="${growthColor}" font-size="12" font-weight="600" font-family="JetBrains Mono,Consolas,monospace">${growthStr}</text>

  <text x="195" y="156" fill="${muted}" font-size="11.5" font-family="JetBrains Mono,Consolas,monospace">★ ${starsStr}   DSH ${rankStr}</text>

  <!-- 30d Trend Sparkline -->
  <text x="340" y="78" fill="${muted}" font-size="10" font-family="JetBrains Mono,Consolas,monospace">30-DAY VELOCITY</text>
  <path d="${area}" fill="url(#pdArea)"/>
  <path d="${line}" fill="none" stroke="#10B981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>

  <!-- Channel distribution bar -->
  <rect x="32" y="198" width="576" height="7" rx="3.5" fill="${border}"/>
  <g clip-path="url(#barClip)">
    ${barSegments}
  </g>
  ${legendItems}
</svg>`;
}
