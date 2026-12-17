import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ADMIN_COOKIE_NAME,
  isAdminRequest,
  isDesktopMode,
  isPublicDashboardEnabled,
  signSessionToken,
  verifyAdminToken,
} from '@/lib/auth';

const LoginSchema = z.object({
  token: z.string().min(1),
});

export async function GET(req: NextRequest) {
  return NextResponse.json({
    authenticated: isAdminRequest(req),
    publicDashboard: isPublicDashboardEnabled(),
    desktopMode: isDesktopMode(),
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Token is required.' }, { status: 400 });
  }

  if (!verifyAdminToken(parsed.data.token)) {
    return NextResponse.json({ error: 'Invalid admin token.' }, { status: 401 });
  }

  const cookieVal = signSessionToken();
  const res = NextResponse.json({ authenticated: true });
  res.cookies.set(ADMIN_COOKIE_NAME, cookieVal, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && !isDesktopMode(),
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ authenticated: false });
  res.cookies.delete(ADMIN_COOKIE_NAME);
  return res;
}
