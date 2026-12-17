import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { discoverProjectAssets } from '@/collectors/discover';
import { isAdminRequest } from '@/lib/auth';

const DiscoverSchema = z.object({
  query: z.string().trim().min(1).max(200),
});

export async function POST(req: NextRequest) {
  if (!isAdminRequest(req)) {
    return NextResponse.json({ error: 'Admin authentication required.' }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = DiscoverSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid query parameter.' }, { status: 400 });
  }

  try {
    const result = await discoverProjectAssets(parsed.data.query);
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Discovery failed' },
      { status: 500 }
    );
  }
}
