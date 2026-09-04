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

    // Compute nextBookingDate and liveOrdersCount using canonical active status and end_date >= today
    const listingIds = (listingsData || []).map((l) => l.id);
    const todayStr = new Date().toISOString().split('T')[0];
    const nextBookingsMap: Record<string, string> = {};
    let liveOrdersCount = 0;

    if (listingIds.length > 0) {
      // 1. Canonical count of active live orders
      const { count } = await adminSupabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .in('listing_id', listingIds)
        .in('status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'])
        .gte('end_date', todayStr);

      liveOrdersCount = count || 0;

      // 2. Earliest upcoming booking date per listing
      const { data: upcomingBookings } = await adminSupabase
        .from('bookings')
        .select('listing_id, start_date')
        .in('listing_id', listingIds)
        .in('status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'])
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
    }, { status: 200 });

  } catch (err: any) {
    console.error('[API ARCHITECTURE EXCEPTION] Failed to process asynchronous metrics calculations:', err.message || err);
    return Response.json({ error: 'Internal pipeline metrics processing failure' }, { status: 500 });
  }
}

