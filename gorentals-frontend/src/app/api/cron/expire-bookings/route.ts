import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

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

    if (cronSecret && authHeader !== `Bearer ${cronSecret}` && !isVercelCron) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const admin = getAdminClient();
    const todayStr = new Date().toISOString().split('T')[0];

    // 2. Try calling stored procedure if available
    try {
      const { data: rpcData, error: rpcError } = await admin.rpc('transition_expired_bookings');
      if (!rpcError && rpcData) {
        return NextResponse.json({
          success: true,
          method: 'rpc',
          result: rpcData
        });
      }
    } catch {
      // Fall through to query execution
    }

    // 3. Fallback direct queries:
    // Transition past confirmed bookings to COMPLETED
    const { data: transitioned, error: updateError } = await admin
      .from('bookings')
      .update({ status: 'COMPLETED', updated_at: new Date().toISOString() })
      .in('status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'])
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
      asOfDate: todayStr
    });
  } catch (err: any) {
    console.error('[cron/expire-bookings] Unexpected failure:', err);
    return NextResponse.json({ error: err.message || 'Internal cron error' }, { status: 500 });
  }
}
