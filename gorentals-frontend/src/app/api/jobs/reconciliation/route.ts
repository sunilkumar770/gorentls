// src/app/api/jobs/reconciliation/route.ts
import { NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/cronAuth';
import { validateEnv } from '@/lib/validateEnv';
import { runReconciliationJob } from '@/services/reconciliationRunner';

async function handleReconciliation(req: Request) {
  try {
    // 1. Authenticate cron request FIRST using constant-time comparison (SEC-09, F-08)
    if (!verifyCronSecret(req)) {
      console.warn('[CRITICAL_ALERT] Reconciliation Cron unauthorized access attempt blocked.');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    validateEnv('reconciliation');
    const result = await runReconciliationJob();
    return NextResponse.json(result);
  } catch (err) {
    console.error('[CRITICAL_ALERT] Reconciliation job crash: Unexpected error in reconciliation route:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function GET(req: Request) {
  return handleReconciliation(req);
}

export async function POST(req: Request) {
  return handleReconciliation(req);
}
