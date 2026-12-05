import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/health
 * Lightweight liveness/readiness endpoint for Kubernetes probes.
 * Does not query the database so probes never hammer Supabase or restart pods on transient DB latency.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
    },
    { status: 200 }
  );
}
