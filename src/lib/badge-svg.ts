import { formatCompactNumber } from './format';

export interface BadgeOptions {
  label: string;
  value: number | string;
  color?: string;
  style?: 'flat' | 'for-the-badge';
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeColor(color?: string): string {
  if (!color) return '#10B981';
  const c = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
  if (/^[a-zA-Z]{3,20}$/.test(c)) return c;
  return '#10B981';
}

function measureTextWidth(text: string, uppercase = false): number {
  const s = uppercase ? text.toUpperCase() : text;
  let px = 0;
  for (const ch of s) {
    if (/[ilI.,:|!]/.test(ch)) px += 4.2;
    else if (/[mwMW@]/.test(ch)) px += 9.2;
    else if (/[A-Z0-9]/.test(ch)) px += 7.2;
    else px += 6.4;
  }
  return Math.ceil(px);
}

export function renderBadgeSvg(options: BadgeOptions): string {
  const style = options.style === 'for-the-badge' ? 'for-the-badge' : 'flat';
  const rawValue =
    typeof options.value === 'number' ? formatCompactNumber(options.value) : options.value;
  const label = escapeXml(options.label.slice(0, 40));
  const value = escapeXml(String(rawValue).slice(0, 32));
  const color = sanitizeColor(options.color);

  if (style === 'for-the-badge') {
    const labelUpper = label.toUpperCase();
    const valUpper = value.toUpperCase();
    const lw = measureTextWidth(labelUpper, true) + 20;
    const vw = measureTextWidth(valUpper, true) + 20;
    const totalW = lw + vw;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="28" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <g shape-rendering="crispEdges">
    <rect width="${lw}" height="28" fill="#18181B"/>
    <rect x="${lw}" width="${vw}" height="28" fill="${color}"/>
  </g>
  <g fill="#FFFFFF" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="10.5">
    <text x="${lw / 2}" y="17.5" fill="#E4E4E7">${labelUpper}</text>
    <text x="${lw + vw / 2}" y="17.5" font-weight="bold" fill="#FFFFFF">${valUpper}</text>
  </g>
</svg>`;
  }

  const lw = measureTextWidth(label) + 14;
  const vw = measureTextWidth(value) + 14;
  const totalW = lw + vw;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="20" role="img" aria-label="${label}: ${value}">
  <title>${label}: ${value}</title>
  <linearGradient id="s" x2="0" y2="100%">
    <stop offset="0" stop-color="#bbb" stop-opacity=".1"/>
    <stop offset="1" stop-opacity=".1"/>
  </linearGradient>
  <clipPath id="r">
    <rect width="${totalW}" height="20" rx="3" fill="#fff"/>
  </clipPath>
  <g clip-path="url(#r)">
    <rect width="${lw}" height="20" fill="#18181B"/>
    <rect x="${lw}" width="${vw}" height="20" fill="${color}"/>
    <rect width="${totalW}" height="20" fill="url(#s)"/>
  </g>
  <g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="11">
    <text aria-hidden="true" x="${lw / 2}" y="15" fill="#010101" fill-opacity=".3">${label}</text>
    <text x="${lw / 2}" y="14" fill="#FAFAFA">${label}</text>
    <text aria-hidden="true" x="${lw + vw / 2}" y="15" fill="#010101" fill-opacity=".3">${value}</text>
    <text x="${lw + vw / 2}" y="14" fill="#FFFFFF" font-weight="600">${value}</text>
  </g>
</svg>`;
}
