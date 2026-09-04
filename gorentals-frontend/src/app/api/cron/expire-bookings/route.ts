import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { CANONICAL_ACTIVE_BOOKING_STATUSES } from '@/constants/bookingStatus';
import { getTodayIST } from '@/utils/dateIST';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function getAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

export async function GET(req: NextRequest) {
  try {
    // 1. Authorization check: Vercel Cron header or CRON_SECRET bearer token
    const authHeader = req.headers.get('authorization');
    const cronSecret = process.env.CRON_SECRET;
    const isVercelCron = req.headers.get('user-agent')?.includes('vercel-cron');

    const isAuthorized = 
      (Boolean(cronSecret) && authHeader === `Bearer ${cronSecret}`) ||
      Boolean(isVercelCron) ||
      process.env.NODE_ENV === 'development';

    if (!isAuthorized) {
      return NextResponse.json({ error: 'Unauthorized cron invocation' }, { status: 401 });
    }

    const admin = getAdminClient();
    const todayStr = getTodayIST();

    // 2. Try calling stored procedure if available
    try {
      const { data: rpcData, error: rpcError } = await admin.rpc('transition_expired_bookings');
      if (!rpcError && rpcData) {
        return NextResponse.json({
          success: true,
          method: 'rpc',
          result: rpcData,
          asOfDateIST: todayStr
        });
      }
    } catch {
      // Fall through to query execution
    }

    // 3. Fallback direct queries:
    // Transition past confirmed bookings to COMPLETED (both status and booking_status)
    const activeStatusList = [...CANONICAL_ACTIVE_BOOKING_STATUSES];
    const { data: transitioned, error: updateError } = await admin
      .from('bookings')
      .update({ 
        status: 'COMPLETED', 
        booking_status: 'COMPLETED', 
        updated_at: new Date().toISOString() 
      })
      .in('status', activeStatusList)
      .lt('end_date', todayStr)
      .select('id');

    if (updateError) {
      console.error('[cron/expire-bookings] Update error:', updateError);
    }

    // Delete expired booking-linked blocked dates
    const { data: deletedBlocks, error: deleteError } = await admin
      .from('blocked_dates')
      .delete()
      .eq('reason', 'BOOKING')
      .lt('end_date', todayStr)
      .select('id');

    if (deleteError) {
      console.error('[cron/expire-bookings] Delete blocks error:', deleteError);
    }

    return NextResponse.json({
      success: true,
      transitionedCount: transitioned?.length || 0,
      clearedBlocksCount: deletedBlocks?.length || 0,
      asOfDateIST: todayStr
    });
  } catch (err: any) {
    console.error('[cron/expire-bookings] Unexpected failure:', err);
    return NextResponse.json({ error: err.message || 'Internal cron error' }, { status: 500 });
  }
}

