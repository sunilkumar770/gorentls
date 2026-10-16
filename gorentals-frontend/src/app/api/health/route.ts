// src/app/api/health/route.ts
import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  const startTime = Date.now();
  let dbStatus: 'healthy' | 'degraded' | 'unreachable' = 'healthy';
  let latencyMs = 0;

  try {
    const admin = getSupabaseAdminClient();
    const { error } = await admin.from('users').select('id', { head: true, count: 'exact' });
    latencyMs = Date.now() - startTime;
    if (error) {
      dbStatus = 'degraded';
    }
  } catch {
    dbStatus = 'unreachable';
    latencyMs = Date.now() - startTime;
  }

  const isHealthy = dbStatus === 'healthy';

  return NextResponse.json(
    {
      status: isHealthy ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      latencyMs,
      services: {
        database: dbStatus,
      },
    },
    { status: isHealthy ? 200 : 503 }
  );
}
