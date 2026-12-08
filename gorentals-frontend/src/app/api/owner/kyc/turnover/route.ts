// src/app/api/owner/kyc/turnover/route.ts
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const user = await getCurrentUser();
    if (!user || !user.id) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const admin = getSupabaseAdminClient();

    // 1. Check owner's tax profile
    const { data: taxProfile, error: taxError } = await admin
      .from('owner_tax_profile')
      .select('gst_status, gstin, tax_collection')
      .eq('user_id', user.id)
      .maybeSingle();

    if (taxError) {
      console.error('[turnover] Error querying tax profile:', taxError);
      return NextResponse.json({ success: false, error: 'Database error fetching tax profile' }, { status: 500 });
    }

    const isUnregistered = taxProfile?.gst_status === 'unregistered';

    // 2. Determine current Indian Financial Year (April 1 to March 31)
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth(); // 0-indexed, 3 = April

    let fyStartDate: Date;
    let fyEndDate: Date;

    if (currentMonth >= 3) {
      // April of current year to March 31 of next year
      fyStartDate = new Date(Date.UTC(currentYear, 3, 1, 0, 0, 0));
      fyEndDate = new Date(Date.UTC(currentYear + 1, 2, 31, 23, 59, 59));
    } else {
      // April of previous year to March 31 of current year
      fyStartDate = new Date(Date.UTC(currentYear - 1, 3, 1, 0, 0, 0));
      fyEndDate = new Date(Date.UTC(currentYear, 2, 31, 23, 59, 59));
    }

    // 3. Compute cumulative gross payouts for this owner in current FY (VULN-24 & VULN-20)
    const { data: payouts, error: payoutError } = await admin
      .from('payouts')
      .select('gross_amount, net_amount, status, created_at')
      .eq('owner_id', user.id)
      .in('status', ['COMPLETED', 'PROCESSED', 'PAID', 'PENDING', 'PROCESSING', 'SUCCESS'])
      .gte('created_at', fyStartDate.toISOString())
      .lte('created_at', fyEndDate.toISOString());

    if (payoutError) {
      console.error('[turnover] Error querying payouts:', payoutError);
      return NextResponse.json({ success: false, error: 'Database error calculating owner turnover' }, { status: 500 });
    }

    const totalTurnover = (payouts || []).reduce((acc, p) => acc + Number((p as any).gross_amount || (p as any).net_amount || 0), 0);
    const threshold = Number(process.env.GST_THRESHOLD_INR || 2000000); // Default Rs 20 Lakh
    const warningThreshold = threshold * 0.8; // 80% (Rs 16 Lakh)

    const percentage = Math.min(100, Math.round((totalTurnover / threshold) * 100));
    const isWarning = isUnregistered && totalTurnover >= warningThreshold && totalTurnover < threshold;
    const isExceeded = isUnregistered && totalTurnover >= threshold;

    return NextResponse.json({
      success: true,
      gstStatus: taxProfile?.gst_status || 'unregistered',
      totalTurnover,
      threshold,
      percentage,
      warningThresholdReached: isWarning,
      limitExceeded: isExceeded,
      financialYear: `${fyStartDate.getUTCFullYear()}-${fyEndDate.getUTCFullYear()}`,
    });
  } catch (err: unknown) {
    console.error('[GET /api/owner/kyc/turnover] Unexpected error:', err);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
