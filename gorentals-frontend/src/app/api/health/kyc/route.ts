// src/app/api/health/kyc/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { verifyCronSecret } from '@/lib/cronAuth';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const KYC_REQUIRED_TABLES = [
  'kyc_drafts',
  'owner_tax_profiles',
  'owner_consents',
  'kyc_declarations',
  'payout_methods',
  'owner_kyc_applications',
] as const;

export async function GET(req: NextRequest | Request) {
  if (!req || !verifyCronSecret(req)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const startTime = Date.now();
  try {
    const admin = getSupabaseAdminClient();
    const tableStatus: Record<string, { exists: boolean }> = {};
    const missingTables: string[] = [];

    await Promise.all(
      KYC_REQUIRED_TABLES.map(async (table) => {
        try {
          const { error } = await admin
            .from(table)
            .select('*', { count: 'exact', head: true });

          if (error) {
            console.error(`[health/kyc] Table check failed for ${table}:`, error.code, error.message);
            tableStatus[table] = { exists: false };
            missingTables.push(table);
          } else {
            tableStatus[table] = { exists: true };
          }
        } catch (err) {
          console.error(`[health/kyc] Unexpected table check error for ${table}:`, err);
          tableStatus[table] = { exists: false };
          missingTables.push(table);
        }
      })
    );

    const isHealthy = missingTables.length === 0;
    const latencyMs = Date.now() - startTime;

    return NextResponse.json(
      {
        status: isHealthy ? 'healthy' : 'degraded',
        allTablesReady: isHealthy,
        latencyMs,
        checkedAt: new Date().toISOString(),
        tables: tableStatus,
        missingTables,
      },
      { status: isHealthy ? 200 : 503 }
    );
  } catch (err: unknown) {
    console.error('[health/kyc] Internal health check failure:', err);
    return NextResponse.json(
      {
        status: 'error',
        allTablesReady: false,
        error: 'Internal health check failure',
        checkedAt: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
