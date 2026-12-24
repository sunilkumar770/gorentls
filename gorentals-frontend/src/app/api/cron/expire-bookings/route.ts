import { NextRequest, NextResponse } from 'next/server';
import { verifyCronSecret } from '@/lib/cronAuth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { getTodayIST } from '@/utils/dateIST';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isValidExpiryRpcResult(
  data: unknown
): data is [{ transitioned_count: number; cleared_blocks_count: number }] {
  if (!Array.isArray(data) || data.length !== 1) {
    return false;
  }
  const row = data[0];
  if (!row || typeof row !== 'object') return false;
  const record = row as Record<string, unknown>;
  return (
    isNonNegativeSafeInteger(record.transitioned_count) &&
    isNonNegativeSafeInteger(record.cleared_blocks_count)
  );
}

export async function GET(req: NextRequest) {
  try {
    // 1. Authorization check: strictly require CRON_SECRET bearer token using constant-time comparison (SEC-05, SEC-09)
    if (!verifyCronSecret(req)) {
      return NextResponse.json({ error: 'Unauthorized cron invocation' }, { status: 401 });
    }

    const admin = getSupabaseAdminClient();
    const todayStr = getTodayIST();

    // 2. Delegate exclusively to the approved database RPC (no direct table fallback writes)
    const { data: rpcData, error: rpcError } = await admin.rpc('transition_expired_bookings');
    if (rpcError || !isValidExpiryRpcResult(rpcData)) {
      console.error('[cron/expire-bookings] Expiry RPC failed');
      return NextResponse.json(
        { success: false, error: 'Expiry RPC failed' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      method: 'rpc',
      result: rpcData,
      asOfDateIST: todayStr,
    });
  } catch {
    console.error('[cron/expire-bookings] Expiry RPC threw');
    return NextResponse.json(
      { success: false, error: 'Expiry RPC failed' },
      { status: 500 }
    );
  }
}

