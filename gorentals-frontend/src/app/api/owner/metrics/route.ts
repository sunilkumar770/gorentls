// src/app/api/owner/metrics/route.ts - High Performance Asynchronous Metrics Processing Engine
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { getOwnerAnalytics } from '@/app/actions/analytics';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { PRICING_CONFIG } from '@/lib/pricing';
import { CANONICAL_ACTIVE_BOOKING_STATUSES } from '@/constants/bookingStatus';
import { getTodayIST } from '@/utils/dateIST';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function getSupabaseAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;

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

    // Fetch owner listings for calendar & inventory control
    const adminSupabase = getSupabaseAdminClient();
    const { data: listingsData } = await adminSupabase
      .from('listings')
      .select('id, title, is_published, price_per_day, images, is_available')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false });

    const totalListings = listingsData?.length ?? analytics.listingIds.length;
    const grossEarnings = analytics.allTime.totalRevenue;
    const platformFeesCollected = Math.round(grossEarnings * PRICING_CONFIG.PLATFORM_FEE_RATE);

    // Compute nextBookingDate and liveOrdersCount using canonical active status and end_date >= today (IST)
    const listingIds = (listingsData || []).map((l) => l.id);
    const todayStr = getTodayIST();
    const nextBookingsMap: Record<string, string> = {};
    let liveOrdersCount = 0;

    // 1. Primary: Try authoritative RPC get_owner_live_order_count
    try {
      const { data: rpcCount, error: rpcErr } = await adminSupabase
        .rpc('get_owner_live_order_count', { p_owner_id: ownerId });
      if (!rpcErr && typeof rpcCount === 'number') {
        liveOrdersCount = rpcCount;
      } else {
        throw rpcErr || new Error('RPC returned invalid count');
      }
    } catch {
      // Fallback: Query active_rental_bookings view or bookings directly
      if (listingIds.length > 0) {
        const { count } = await adminSupabase
          .from('bookings')
          .select('id', { count: 'exact', head: true })
          .in('listing_id', listingIds)
          .in('status', [...CANONICAL_ACTIVE_BOOKING_STATUSES])
          .gte('end_date', todayStr);
        liveOrdersCount = count || 0;
      }
    }

    // 2. Earliest upcoming booking date per listing
    if (listingIds.length > 0) {
      const { data: upcomingBookings } = await adminSupabase
        .from('bookings')
        .select('listing_id, start_date')
        .in('listing_id', listingIds)
        .in('status', [...CANONICAL_ACTIVE_BOOKING_STATUSES])
        .gte('end_date', todayStr)
        .order('start_date', { ascending: true });

      if (upcomingBookings) {
        for (const b of upcomingBookings) {
          if (!nextBookingsMap[b.listing_id]) {
            nextBookingsMap[b.listing_id] = b.start_date;
          }
        }
      }
    }

    const enrichedListings = (listingsData || []).map((l) => ({
      ...l,
      nextBookingDate: nextBookingsMap[l.id] || null,
    }));

    return Response.json({
      success: true,
      metrics: {
        totalListings,
        activeRentalsCount: liveOrdersCount,
        grossEarnings,
        platformFeesCollected
      },
      analytics,
      listings: enrichedListings
    }, { 
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0'
      }
    });

  } catch (err: any) {
    console.error('[API ARCHITECTURE EXCEPTION] Failed to process asynchronous metrics calculations:', err.message || err);
    return Response.json({ error: 'Internal pipeline metrics processing failure' }, { status: 500 });
  }
}

