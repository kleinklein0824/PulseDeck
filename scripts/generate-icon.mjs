import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ICO_DIB_SIZES = [16, 24, 32, 48, 64, 128];
const ALL_ICO_SIZES = [...ICO_DIB_SIZES, 256];

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(rgba, width, height) {
  const stride = 1 + width * 4;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowOut = y * stride;
    raw[rowOut] = 0; // PNG filter type 0
    rgba.copy(raw, rowOut + 1, y * width * 4, (y + 1) * width * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIcoDib32(rgba, size) {
  const xorSize = size * size * 4;
  const andRowStride = Math.ceil(size / 32) * 4;
  const andSize = andRowStride * size;

  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // biCompression = BI_RGB
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  const xorBuf = Buffer.alloc(xorSize);
  const andBuf = Buffer.alloc(andSize);

  // Bottom-up row order, BGRA pixel order
  for (let y = 0; y < size; y++) {
    const srcRow = (size - 1 - y) * size * 4;
    const dstXorRow = y * size * 4;
    const dstAndRow = y * andRowStride;

    for (let x = 0; x < size; x++) {
      const si = srcRow + x * 4;
      const di = dstXorRow + x * 4;
      const r = rgba[si];
      const g = rgba[si + 1];
      const b = rgba[si + 2];
      const a = rgba[si + 3];

      if (a === 0) {
        xorBuf[di] = 0;
        xorBuf[di + 1] = 0;
        xorBuf[di + 2] = 0;
        xorBuf[di + 3] = 0;
      } else {
        xorBuf[di] = b;
        xorBuf[di + 1] = g;
        xorBuf[di + 2] = r;
        xorBuf[di + 3] = a;
      }

      if (a < 16) {
        andBuf[dstAndRow + (x >> 3)] |= 1 << (7 - (x & 7));
      }
    }
  }

  return Buffer.concat([header, xorBuf, andBuf]);
}

function encodeMultiResIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // icon type
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0; // color palette
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(entry.payload.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.payload.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.payload)]);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function mixRgb(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return [
    c1[0] + (c2[0] - c1[0]) * k,
    c1[1] + (c2[1] - c1[1]) * k,
    c1[2] + (c2[2] - c1[2]) * k,
  ];
}

function blendOver(dst, src, alpha) {
  const a = clamp(alpha, 0, 1);
  dst[0] = dst[0] * (1 - a) + src[0] * a;
  dst[1] = dst[1] * (1 - a) + src[1] * a;
  dst[2] = dst[2] * (1 - a) + src[2] * a;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function roundedBoxSdf(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// Multi-channel emerald -> mint-teal -> electric cyan gradient
function sampleBrandGradient(t) {
  const k = clamp(t, 0, 1);
  if (k <= 0.52) {
    return mixRgb([16, 185, 129], [45, 212, 191], k / 0.52); // #10B981 -> #2DD4BF
  }
  return mixRgb([45, 212, 191], [56, 189, 248], (k - 0.52) / 0.48); // #2DD4BF -> #38BDF8
}

// Canonical polyline: flat lead-in -> pre-pulse rise -> download chevron valley -> breakout summit
const PULSE_POINTS = [
  [44, 132],
  [72, 132],
  [94, 92],
  [128, 160],
  [174, 76],
];

function evalPulseCurveY(x) {
  for (let i = 0; i < PULSE_POINTS.length - 1; i++) {
    const [x1, y1] = PULSE_POINTS[i];
    const [x2, y2] = PULSE_POINTS[i + 1];
    if (x >= x1 && x <= x2) {
      const t = (x - x1) / (x2 - x1);
      return y1 + (y2 - y1) * t;
    }
  }
  return null;
}

// Exact signed distance to 4-point quadratic Bezier star (matching SVG Q-curve astroid)
const STAR_ARC_STEPS = 16;
function starSdf(x, y, cx, cy, radius) {
  const ax = Math.abs(x - cx);
  const ay = Math.abs(y - cy);
  const inside = Math.sqrt(ax / radius) + Math.sqrt(ay / radius) <= 1;

  let minDist = Infinity;
  let prevX = 0;
  let prevY = radius;
  for (let i = 1; i <= STAR_ARC_STEPS; i++) {
    const t = i / STAR_ARC_STEPS;
    const omt = 1 - t;
    const curX = t * t * radius;
    const curY = omt * omt * radius;
    const d = distToSegment(ax, ay, prevX, prevY, curX, curY);
    if (d < minDist) minDist = d;
    prevX = curX;
    prevY = curY;
  }

  return inside ? -minDist : minDist;
}

function renderIconRgba(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = size <= 64 ? 6 : 4;
  const invSamples = 1 / (ss * ss);
  const scaleTo256 = 256 / size;
  const aaWidth = Math.max(1.0, scaleTo256 * 0.9);

  // Optical sizing adjustments for crisp small Windows Explorer & tray icons
  const strokeRadius = size >= 64 ? 10.5 : size >= 48 ? 11.5 : size >= 32 ? 12.5 : 14.0;
  const dockHalfH = size >= 48 ? 8.5 : size >= 32 ? 9.2 : 10.0;
  const dockCy = 202.5;
  const starRadius = size <= 32 ? 26 : 22;
  const rimWidth = size >= 64 ? 2.6 : size >= 32 ? 3.5 : 5.0;
  const showRadarRings = size >= 64;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;

      for (let sy = 0; sy < ss; sy++) {
        const y = (py + (sy + 0.5) / ss) * scaleTo256;
        for (let sx = 0; sx < ss; sx++) {
          const x = (px + (sx + 0.5) / ss) * scaleTo256;

          // 1. Obsidian Glass Squircle Tile (12..244, rx=54)
          const tileDist = roundedBoxSdf(x, y, 128, 128, 116, 116, 54);
          const tileAlpha = 1 - smoothstep(-aaWidth * 0.6, aaWidth * 0.6, tileDist);
          if (tileAlpha <= 0.001) continue;

          // Diagonal slate-to-obsidian base (#151D26 -> #080B10)
          const diagT = clamp((x - 12 + (y - 12)) / 464, 0, 1);
          const col = mixRgb([21, 29, 38], [8, 11, 16], diagT);

          // Ambient multi-channel telemetry aura (emerald + cyan + warm starlight)
          const dEmerald = Math.hypot(x - 116, y - 138);
          if (dEmerald < 112) {
            const g = Math.pow(1 - dEmerald / 112, 2.1) * 0.22;
            blendOver(col, [16, 185, 129], g);
          }
          const dCyan = Math.hypot(x - 178, y - 86);
          if (dCyan < 92) {
            const g = Math.pow(1 - dCyan / 92, 2.1) * 0.16;
            blendOver(col, [6, 182, 212], g);
          }
          const dGoldAura = Math.hypot(x - 198, y - 56);
          if (dGoldAura < 64) {
            const g = Math.pow(1 - dGoldAura / 64, 2.2) * 0.17;
            blendOver(col, [251, 191, 36], g);
          }

          // Concentric telemetry radar arcs (large sizes only)
          if (showRadarRings) {
            const rCenter = Math.hypot(x - 128, y - 128);
            const ring1 = Math.abs(rCenter - 58);
            const ring2 = Math.abs(rCenter - 90);
            const ringDist = Math.min(ring1, ring2);
            if (ringDist < 1.3) {
              const ra = (1 - smoothstep(0.3, 1.3, ringDist)) * 0.085;
              blendOver(col, [148, 163, 184], ra);
            }
          }

          // 2. Area-Chart Wash under the Pulse Curve down to y = 185
          if (x >= 44 && x <= 174 && y <= 185) {
            const curveY = evalPulseCurveY(x);
            if (curveY !== null && y >= curveY) {
              const vertT = clamp((y - curveY) / Math.max(1, 185 - curveY), 0, 1);
              const horizT = clamp((x - 44) / (174 - 44), 0, 1);
              const edgeFade = smoothstep(44, 54, x) * (1 - smoothstep(164, 174, x));
              const bottomFade = 1 - smoothstep(168, 185, y);
              const washAlpha = lerp(0.22, 0.0, Math.pow(vertT, 0.8)) * edgeFade * bottomFade;
              blendOver(col, sampleBrandGradient(horizT), washAlpha);
            }
          }

          // Soft neon bloom behind pulse & dock
          let minPulseDist = 999;
          for (let i = 0; i < PULSE_POINTS.length - 1; i++) {
            const [x1, y1] = PULSE_POINTS[i];
            const [x2, y2] = PULSE_POINTS[i + 1];
            minPulseDist = Math.min(minPulseDist, distToSegment(x, y, x1, y1, x2, y2));
          }
          if (minPulseDist < strokeRadius + 14) {
            const bloomT = clamp((x - 44) / (174 - 44), 0, 1);
            const bloom =
              Math.pow(1 - clamp((minPulseDist - strokeRadius) / 14, 0, 1), 2.2) * 0.24;
            blendOver(col, sampleBrandGradient(bloomT), bloom);
          }

          // Central dock target reflection at (128, 186) beneath download V-tip
          const dockRefl = Math.hypot((x - 128) * 0.55, y - 188);
          if (dockRefl < 26) {
            const rGlow = Math.pow(1 - dockRefl / 26, 2) * 0.26;
            blendOver(col, [103, 232, 249], rGlow);
          }

          // 3. Luminous "Deck" Download Dock (x=54..202, cy=202.5)
          const dockDist = roundedBoxSdf(x, y, 128, dockCy, 74, dockHalfH, dockHalfH);
          if (dockDist < aaWidth) {
            const dockAlpha = 1 - smoothstep(-aaWidth * 0.55, aaWidth * 0.55, dockDist);
            const dockT = clamp((x - 54) / 148, 0, 1);
            const dockCol = sampleBrandGradient(dockT);
            // Subtle top specular highlight on the dock pill
            const topSpec = smoothstep(dockCy + 1, dockCy - dockHalfH, y) * 0.34;
            blendOver(dockCol, [236, 253, 245], topSpec);
            // Extra center cyan glint right under the downward download tip
            const centerGlint = Math.exp(-Math.pow((x - 128) / 22, 2)) * 0.24;
            blendOver(dockCol, [224, 242, 254], centerGlint);
            blendOver(col, dockCol, dockAlpha);
          }

          // 4. Hero "Download-Pulse Breakout" Ribbon
          if (minPulseDist < strokeRadius + aaWidth) {
            const strokeAlpha =
              1 - smoothstep(strokeRadius - aaWidth * 0.55, strokeRadius + aaWidth * 0.55, minPulseDist);
            const pulseT = clamp((x - 44) / (174 - 44), 0, 1);
            const strokeCol = sampleBrandGradient(pulseT);
            // Inner bright mint-white telemetry core
            const coreAlpha =
              (1 - smoothstep(strokeRadius * 0.15, strokeRadius * 0.45, minPulseDist)) * 0.34;
            blendOver(strokeCol, [236, 253, 245], coreAlpha);
            blendOver(col, strokeCol, strokeAlpha);
          }

          // 5. Telemetry Star Peak at (198, 56)
          const starDist = starSdf(x, y, 198, 56, starRadius);
          if (starDist < 10) {
            const starHalo = Math.pow(1 - clamp(Math.max(0, starDist) / 10, 0, 1), 2) * 0.36;
            blendOver(col, [251, 191, 36], starHalo);
          }
          if (starDist < aaWidth) {
            const starAlpha = 1 - smoothstep(-aaWidth * 0.55, aaWidth * 0.55, starDist);
            const rStar = Math.hypot(x - 198, y - 56) / starRadius;
            // White-cream center -> Starlight Gold (#FBBF24) -> Warm Amber (#F59E0B)
            const starCol =
              rStar < 0.42
                ? mixRgb([255, 255, 255], [254, 249, 195], rStar / 0.42)
                : mixRgb([254, 249, 195], [245, 158, 11], clamp((rStar - 0.42) / 0.58, 0, 1));
            blendOver(col, starCol, starAlpha);
          }

          // Glass rim bevel inside tile edge (#4B6175 top-left -> #1E293B bottom-right)
          if (tileDist > -rimWidth && tileDist < 0.5) {
            const rimMask =
              smoothstep(-rimWidth, -rimWidth * 0.45, tileDist) *
              (1 - smoothstep(-0.3, 0.5, tileDist));
            const rimCol = mixRgb([75, 97, 117], [30, 41, 59], diagT);
            blendOver(col, rimCol, rimMask * 0.85);
          }

          // Premultiplied accumulation for clean subpixel edges
          accR += col[0] * tileAlpha;
          accG += col[1] * tileAlpha;
          accB += col[2] * tileAlpha;
          accA += tileAlpha;
        }
      }

      const avgA = accA * invSamples;
      const outIdx = (py * size + px) * 4;
      if (avgA <= 0.001) {
        rgba[outIdx] = 0;
        rgba[outIdx + 1] = 0;
        rgba[outIdx + 2] = 0;
        rgba[outIdx + 3] = 0;
      } else {
        rgba[outIdx] = Math.round(clamp(accR * invSamples / avgA, 0, 255));
        rgba[outIdx + 1] = Math.round(clamp(accG * invSamples / avgA, 0, 255));
        rgba[outIdx + 2] = Math.round(clamp(accB * invSamples / avgA, 0, 255));
        rgba[outIdx + 3] = Math.round(clamp(avgA * 255, 0, 255));
      }
    }
  }

  return rgba;
}

function buildCanonicalSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <defs>
    <linearGradient id="pdTileBg" x1="12" y1="12" x2="244" y2="244" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#151D26"/>
      <stop offset="100%" stop-color="#080B10"/>
    </linearGradient>
    <linearGradient id="pdTileRim" x1="12" y1="12" x2="244" y2="244" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#4B6175"/>
      <stop offset="55%" stop-color="#273445"/>
      <stop offset="100%" stop-color="#1E293B"/>
    </linearGradient>
    <radialGradient id="pdAuraEmerald" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(116 138) scale(112)">
      <stop offset="0%" stop-color="#10B981" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#10B981" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="pdAuraCyan" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(178 86) scale(92)">
      <stop offset="0%" stop-color="#06B6D4" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#06B6D4" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="pdAuraGold" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(198 56) scale(64)">
      <stop offset="0%" stop-color="#FBBF24" stop-opacity="0.2"/>
      <stop offset="100%" stop-color="#FBBF24" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="pdBrandStroke" x1="44" y1="120" x2="174" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#10B981"/>
      <stop offset="52%" stop-color="#2DD4BF"/>
      <stop offset="100%" stop-color="#38BDF8"/>
    </linearGradient>
    <linearGradient id="pdDockFill" x1="54" y1="202.5" x2="202" y2="202.5" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#10B981"/>
      <stop offset="52%" stop-color="#2DD4BF"/>
      <stop offset="100%" stop-color="#38BDF8"/>
    </linearGradient>
    <linearGradient id="pdAreaWash" x1="109" y1="76" x2="109" y2="185" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2DD4BF" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#10B981" stop-opacity="0.02"/>
    </linearGradient>
    <radialGradient id="pdStarFill" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(198 56) scale(22)">
      <stop offset="0%" stop-color="#FFFFFF"/>
      <stop offset="42%" stop-color="#FEF9C3"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </radialGradient>
    <filter id="pdGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feGaussianBlur stdDeviation="5" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>

  <!-- Obsidian glass squircle tile -->
  <rect x="12" y="12" width="232" height="232" rx="54" fill="url(#pdTileBg)"/>
  <rect x="12" y="12" width="232" height="232" rx="54" fill="url(#pdAuraEmerald)"/>
  <rect x="12" y="12" width="232" height="232" rx="54" fill="url(#pdAuraCyan)"/>
  <rect x="12" y="12" width="232" height="232" rx="54" fill="url(#pdAuraGold)"/>

  <!-- Telemetry radar arcs -->
  <circle cx="128" cy="128" r="58" stroke="#94A3B8" stroke-opacity="0.085" stroke-width="1.2"/>
  <circle cx="128" cy="128" r="90" stroke="#94A3B8" stroke-opacity="0.085" stroke-width="1.2"/>

  <!-- Area chart wash beneath the pulse curve -->
  <path d="M44 132 L72 132 L94 92 L128 160 L174 76 L174 185 L44 185 Z" fill="url(#pdAreaWash)"/>

  <!-- Luminous Deck download dock -->
  <rect x="54" y="194" width="148" height="17" rx="8.5" fill="url(#pdDockFill)"/>
  <rect x="56" y="195.5" width="144" height="4" rx="2" fill="#ECFDF5" fill-opacity="0.28"/>

  <!-- Hero Download-Pulse Breakout ribbon -->
  <path
    d="M44 132 L72 132 L94 92 L128 160 L174 76"
    stroke="url(#pdBrandStroke)"
    stroke-width="21"
    stroke-linecap="round"
    stroke-linejoin="round"
    filter="url(#pdGlow)"
  />
  <path
    d="M44 132 L72 132 L94 92 L128 160 L174 76"
    stroke="#ECFDF5"
    stroke-opacity="0.32"
    stroke-width="6.5"
    stroke-linecap="round"
    stroke-linejoin="round"
  />

  <!-- Telemetry Star Peak (GitHub Stars & milestone spark) -->
  <path
    d="M198 34 Q198 56 220 56 Q198 56 198 78 Q198 56 176 56 Q198 56 198 34 Z"
    fill="url(#pdStarFill)"
    filter="url(#pdGlow)"
  />

  <!-- Crisp glass rim bevel -->
  <rect x="13.2" y="13.2" width="229.6" height="229.6" rx="52.8" stroke="url(#pdTileRim)" stroke-width="2.4"/>
</svg>
`;
}

const rootDir = process.cwd();
const electronDir = path.resolve(rootDir, 'electron');
const appDir = path.resolve(rootDir, 'src', 'app');
fs.mkdirSync(electronDir, { recursive: true });
fs.mkdirSync(appDir, { recursive: true });

const icoEntries = [];
let png256Buf = null;

for (const size of ALL_ICO_SIZES) {
  const rgba = renderIconRgba(size);
  if (size === 256) {
    png256Buf = encodePng(rgba, 256, 256);
    icoEntries.push({ size: 256, payload: png256Buf });
  } else {
    icoEntries.push({ size, payload: encodeIcoDib32(rgba, size) });
  }
}

const icoBuf = encodeMultiResIco(icoEntries);
const svgText = buildCanonicalSvg();

const pngPath = path.join(electronDir, 'icon.png');
const icoPath = path.join(electronDir, 'icon.ico');
const electronSvgPath = path.join(electronDir, 'icon.svg');
const appSvgPath = path.join(appDir, 'icon.svg');

fs.writeFileSync(pngPath, png256Buf);
fs.writeFileSync(icoPath, icoBuf);
fs.writeFileSync(electronSvgPath, svgText, 'utf8');
fs.writeFileSync(appSvgPath, svgText, 'utf8');

console.log(
  `Generated:\n  - ${pngPath} (${png256Buf.length} bytes)\n  - ${icoPath} (${icoBuf.length} bytes, ${icoEntries.length} resolutions: ${ALL_ICO_SIZES.join(', ')})\n  - ${electronSvgPath}\n  - ${appSvgPath}`
);
