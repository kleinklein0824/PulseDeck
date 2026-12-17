import crypto from 'node:crypto';
import type { NextRequest } from 'next/server';

export const ADMIN_COOKIE_NAME = 'pd_admin_session';

function getAdminSecret(): string {
  return process.env.ADMIN_TOKEN || 'pulsedeck-dev-admin';
}

function getCronSecret(): string {
  return process.env.CRON_SECRET || getAdminSecret();
}

export function isPublicDashboardEnabled(): boolean {
  return process.env.PUBLIC_DASHBOARD !== 'false';
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(issuedAtMs = Date.now()): string {
  const payload = `admin:${issuedAtMs}`;
  const sig = crypto
    .createHmac('sha256', getAdminSecret())
    .update(payload)
    .digest('hex');
  return `${payload}.${sig}`;
}

export function verifySessionToken(cookieValue: string | undefined): boolean {
  if (!cookieValue) return false;
  const dotIdx = cookieValue.lastIndexOf('.');
  if (dotIdx === -1) return false;
  const payload = cookieValue.slice(0, dotIdx);
  const sig = cookieValue.slice(dotIdx + 1);
  if (!payload.startsWith('admin:')) return false;
  const expectedSig = crypto
    .createHmac('sha256', getAdminSecret())
    .update(payload)
    .digest('hex');
  return safeEqual(sig, expectedSig);
}

export function verifyAdminToken(candidate: string): boolean {
  return safeEqual(candidate.trim(), getAdminSecret());
}

export function isDesktopMode(): boolean {
  return process.env.PULSEDECK_DESKTOP === '1';
}

export function isDesktopLocalRequest(req: NextRequest): boolean {
  if (!isDesktopMode()) return false;
  const host = (req.headers.get('host') || '').toLowerCase();
  return host.startsWith('127.0.0.1') || host.startsWith('localhost');
}

export function isAdminRequest(req: NextRequest): boolean {
  if (isDesktopLocalRequest(req)) return true;
  const authHeader = req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (verifyAdminToken(bearer)) return true;
  }
  const cookieVal = req.cookies.get(ADMIN_COOKIE_NAME)?.value;
  return verifySessionToken(cookieVal);
}

export function isCronRequest(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization');
  if (authHeader?.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (safeEqual(bearer, getCronSecret()) || safeEqual(bearer, getAdminSecret())) {
      return true;
    }
  }
  return false;
}

export function canReadPublic(req: NextRequest): boolean {
  if (isPublicDashboardEnabled()) return true;
  return isAdminRequest(req);
}

/**
 * Blocks SSRF targets (localhost, private RFC1918 ranges, link-local metadata IPs).
 */
export function isSafeWebhookUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return false;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }
  // Check IPv4 private / link-local ranges
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10) return false;
    if (a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 0) return false;
  }
  return true;
}

export function maskDestination(dest: string): string {
  const trimmed = dest.trim();
  if (trimmed.includes('@') && !trimmed.startsWith('http')) {
    const [user, domain] = trimmed.split('@');
    return `${user.slice(0, 2)}***@${domain}`;
  }
  try {
    const u = new URL(trimmed);
    const tail = u.pathname.length > 6 ? `****${u.pathname.slice(-4)}` : '****';
    return `${u.origin}/${tail}`;
  } catch {
    return trimmed.length > 8 ? `${trimmed.slice(0, 4)}****${trimmed.slice(-4)}` : '****';
  }
}
