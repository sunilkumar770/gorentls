// src/app/api/health/route.ts
// Production Health Check Route with Canonical Compliance Table & View Verification
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { verifyCronSecret } from '@/lib/cronAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const CANONICAL_COMPLIANCE_TABLES = [
  'store_onboarding_profiles',
  'owner_payout_accounts',
  'owner_tax_profiles',
  'owner_consents',
  'owner_consent_logs',
  'owner_verification_results',
  'kyc_document_access_logs',
  'user_effective_kyc',
  'active_rental_bookings',
] as const;

export async function GET(req: NextRequest) {
  const isAuthenticated = verifyCronSecret(req);
  const startTime = Date.now();
  let dbStatus: 'healthy' | 'degraded' | 'unreachable' = 'healthy';
  const complianceTableStatus: Record<string, 'healthy' | 'degraded' | 'error'> = {};
  let latencyMs = 0;

  try {
    const admin = getSupabaseAdminClient();

    // 1. Core database connectivity probe
    const coreQuery = admin.from('users').select('id', { head: true, count: 'exact' });
    const { error: coreDbError } = typeof (coreQuery as any)?.limit === 'function'
      ? await (coreQuery as any).limit(1)
      : await coreQuery;

    if (coreDbError) {
      dbStatus = 'degraded';
    }

    if (!isAuthenticated) {
      const isHealthy = dbStatus === 'healthy';
      return NextResponse.json(
        {
          status: isHealthy ? 'healthy' : 'degraded',
          timestamp: new Date().toISOString(),
        },
        { status: isHealthy ? 200 : 503 }
      );
    }

    // 2. Canonical compliance tables & views health probes (authenticated only)
    await Promise.all(
      CANONICAL_COMPLIANCE_TABLES.map(async (tableName) => {
        try {
          const tableQuery = admin.from(tableName).select('*', { head: true, count: 'exact' });
          const { error } = typeof (tableQuery as any)?.limit === 'function'
            ? await (tableQuery as any).limit(1)
            : await tableQuery;

          if (error) {
            complianceTableStatus[tableName] = 'degraded';
            dbStatus = 'degraded';
          } else {
            complianceTableStatus[tableName] = 'healthy';
          }
        } catch {
          complianceTableStatus[tableName] = 'error';
          dbStatus = 'degraded';
        }
      })
    );

    latencyMs = Date.now() - startTime;
  } catch {
    dbStatus = 'unreachable';
    latencyMs = Date.now() - startTime;
  }

  const isHealthy = dbStatus === 'healthy';

  if (!isAuthenticated) {
    return NextResponse.json(
      {
        status: 'degraded',
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  return NextResponse.json(
    {
      status: isHealthy ? 'healthy' : 'degraded',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      latencyMs,
      services: {
        database: dbStatus,
        complianceTables: complianceTableStatus,
      },
    },
    { status: isHealthy ? 200 : 503 }
  );
}
