// src/app/api/owner/metrics/route.ts - High Performance Asynchronous Metrics Processing Engine
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { getOwnerAnalytics } from '@/app/actions/analytics';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { PRICING_CONFIG } from '@/lib/pricing';

function getSupabaseAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value;

    if (!token) {
      return Response.json({ error: 'Unauthenticated transaction request context' }, { status: 401 });
    }

    const payload = await verifyAndParseToken(token);
    if (!payload || isTokenExpired(payload)) {
      return Response.json({ error: 'Invalid or expired credentials token context' }, { status: 401 });
    }

    const ownerId = payload.sub;

    // Fetch the unified owner analytics stats
    const analytics = await getOwnerAnalytics(ownerId);

    // Maintain backwards compatibility for the active KPI metrics cards
    const totalListings = analytics.listingIds.length;
    const activeRentalsCount = analytics.allTime.confirmedBookings; // Confirmed/in-use/returned active bookings count
    const grossEarnings = analytics.allTime.totalRevenue;
    const platformFeesCollected = Math.round(grossEarnings * PRICING_CONFIG.PLATFORM_FEE_RATE);

    return Response.json({
      success: true,
      metrics: {
        totalListings,
        activeRentalsCount,
        grossEarnings,
        platformFeesCollected
      },
      analytics
    }, { status: 200 });

  } catch (err: any) {
    console.error('[API ARCHITECTURE EXCEPTION] Failed to process asynchronous metrics calculations:', err.message || err);
    return Response.json({ error: 'Internal pipeline metrics processing failure' }, { status: 500 });
  }
}

