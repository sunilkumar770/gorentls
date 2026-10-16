// src/app/api/health/kyc/route.ts
import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const KYC_REQUIRED_TABLES = [
  'kyc_drafts',
  'owner_tax_profile',
  'kyc_declarations',
  'payout_methods',
  'owner_kyc_applications',
] as const;

export async function GET() {
  try {
    const admin = getSupabaseAdminClient();
    const tableStatus: Record<string, { exists: boolean; code?: string; message?: string }> = {};
    const missingTables: string[] = [];

    await Promise.all(
      KYC_REQUIRED_TABLES.map(async (table) => {
        try {
          const { error } = await admin
            .from(table)
            .select('*', { count: 'exact', head: true });

          if (error) {
            const isMissing = error.code === 'PGRST205' || error.code === '42P01';
            tableStatus[table] = {
              exists: !isMissing,
              code: error.code,
              message: error.message,
            };
            if (isMissing) {
              missingTables.push(table);
            }
          } else {
            tableStatus[table] = { exists: true };
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unknown error';
          tableStatus[table] = { exists: false, message: msg };
          missingTables.push(table);
        }
      })
    );

    const isHealthy = missingTables.length === 0;

    return NextResponse.json(
      {
        status: isHealthy ? 'healthy' : 'degraded',
        allTablesReady: isHealthy,
        checkedAt: new Date().toISOString(),
        tables: tableStatus,
        missingTables,
      },
      { status: isHealthy ? 200 : 503 }
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Internal health check failure';
    return NextResponse.json(
      {
        status: 'error',
        allTablesReady: false,
        error: msg,
        checkedAt: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}
