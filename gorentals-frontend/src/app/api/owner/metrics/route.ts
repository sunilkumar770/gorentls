// src/app/api/owner/metrics/route.ts - High Performance Asynchronous Metrics Processing Engine
import { cookies } from 'next/headers';
import { resolveServerAuthSession } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { getOwnerAnalytics } from '@/app/actions/analytics';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { PRICING_CONFIG } from '@/lib/pricing';
import { CANONICAL_ACTIVE_BOOKING_STATUSES } from '@/constants/bookingStatus';
import { getTodayIST } from '@/utils/dateIST';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    let ownerId: string | null = null;

    const session = await resolveServerAuthSession();
    if (session?.userId) {
      ownerId = session.userId;
    } else {
      const cookieStore = await cookies();
      const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;

      if (!token) {
        return Response.json({ error: 'Unauthenticated transaction request context' }, { status: 401 });
      }

      const payload = await verifyAndParseToken(token);
      if (!payload || isTokenExpired(payload)) {
        return Response.json({ error: 'Invalid or expired credentials token context' }, { status: 401 });
      }

      ownerId = payload.sub;
    }
    const adminSupabase = getSupabaseAdminClient();

    const { data: dbUser, error: dbErr } = await adminSupabase
      .from('users')
      .select('user_type, is_active')
      .eq('id', ownerId)
      .maybeSingle();

    if (dbErr || !dbUser || dbUser.is_active === false || dbUser.is_active === null) {
      return Response.json({ error: 'Forbidden: account deactivated or unavailable' }, { status: 403 });
    }

    const effectiveRole = String(dbUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();

    if (!['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(effectiveRole)) {
      return Response.json({ error: 'Forbidden: owner privileges required' }, { status: 403 });
    }

    // Fetch the unified owner analytics stats
    const analytics = await getOwnerAnalytics(ownerId);

    // Fetch owner listings for calendar & inventory control
    const { data: listingsData, error: listingsErr } = await adminSupabase
      .from('listings')
      .select('id, title, is_published, price_per_day, images, is_available')
      .eq('owner_id', ownerId)
      .order('created_at', { ascending: false });

    if (listingsErr) {
      console.error('[GET /api/owner/metrics] Failed to fetch listings:', listingsErr);
      return Response.json({ error: 'Failed to load owner metrics' }, { status: 500 });
    }

    // Separate published live listings from drafts
    const publishedListings = (listingsData || []).filter((l) => l.is_published !== false);
    const draftListings = (listingsData || []).filter((l) => l.is_published === false);

    const totalListings = publishedListings.length;
    const totalDrafts = draftListings.length;
    const grossEarnings = analytics.allTime.totalRevenue;
    const platformFeesCollected = Math.round(grossEarnings * PRICING_CONFIG.PLATFORM_FEE_RATE);

    // Compute nextBookingDate and liveOrdersCount using canonical active status and end_date >= today (IST)
    const listingIds = (listingsData || []).map((l) => l.id);
    const todayStr = getTodayIST();
    const nextBookingsMap: Record<string, string> = {};
    let liveOrdersCount = 0;
    let pendingReviewCount = 0;
    let upcomingCount = 0;
    let completedCount = 0;
    let pendingRequests: any[] = [];

    // 1. Authoritative pending bookings query for owner action center
    if (listingIds.length > 0) {
      const { data: pendingData, error: pendingErr } = await adminSupabase
        .from('bookings')
        .select(`
          id, listing_id, renter_id, start_date, end_date, total_days,
          rental_amount, total_amount, advance_amount, status, booking_status, created_at,
          renter:users!bookings_renter_id_fkey (id, full_name, email, phone)
        `)
        .in('listing_id', listingIds)
        .in('status', ['PENDING', 'PENDING_OWNER_REVIEW'])
        .order('created_at', { ascending: false });

      if (pendingErr) {
        console.error('[GET /api/owner/metrics] Failed to fetch pending bookings:', pendingErr);
      }

      if (pendingData) {
        pendingReviewCount = pendingData.length;
        const listingMap = new Map((listingsData || []).map((l) => [l.id, l]));
        pendingRequests = pendingData.map((p: any) => {
          const l = listingMap.get(p.listing_id);
          const rawImg = Array.isArray(l?.images) ? l.images[0] : null;
          return {
            id: p.id,
            listingId: p.listing_id,
            listingTitle: l?.title || 'Rental Vehicle',
            listingImage: rawImg,
            renterName: p.renter?.full_name || 'Verified Renter',
            startDate: p.start_date,
            endDate: p.end_date,
            totalDays: p.total_days || 1,
            totalAmount: p.total_amount || 0,
            advanceAmount: p.advance_amount || 0,
            createdAt: p.created_at,
          };
        });
      }

      // 2. Upcoming rentals count (CONFIRMED and future)
      const { count: upCount } = await adminSupabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .in('listing_id', listingIds)
        .eq('status', 'CONFIRMED')
        .gte('start_date', todayStr);
      upcomingCount = upCount || 0;

      // 3. Completed bookings count
      const { count: compCount } = await adminSupabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .in('listing_id', listingIds)
        .eq('status', 'COMPLETED');
      completedCount = compCount || 0;
    }

    // 4. Primary: Try authoritative RPC get_owner_live_order_count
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

    // 5. Earliest upcoming booking date per listing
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

    // Enrich only published listings for live calendar availability
    const enrichedPublishedListings = publishedListings.map((l) => ({
      ...l,
      nextBookingDate: nextBookingsMap[l.id] || null,
    }));

    const enrichedDraftListings = draftListings.map((l) => ({
      ...l,
      nextBookingDate: null,
    }));

    return Response.json({
      success: true,
      metrics: {
        totalListings,
        totalDrafts,
        pendingReviewCount,
        upcomingCount,
        activeRentalsCount: liveOrdersCount,
        completedCount,
        grossEarnings,
        platformFeesCollected
      },
      pendingRequests,
      analytics,
      listings: enrichedPublishedListings,
      drafts: enrichedDraftListings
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

