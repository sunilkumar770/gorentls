import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireOwner } from '@/lib/requireOwner';
import { getTodayIST } from '@/utils/dateIST';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

export async function GET(req: NextRequest) {
  try {
    const owner = await requireOwner(req);
    if (!owner) {
      return NextResponse.json(
        { success: false, message: 'Unauthenticated or unauthorized context' },
        { status: 401 }
      );
    }

    const supabase = getSupabaseAdmin();

    // Try RPC get_owner_inventory first
    try {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('get_owner_inventory', {
        p_owner_id: owner.id,
      });

      if (!rpcErr && Array.isArray(rpcData)) {
        return NextResponse.json({
          success: true,
          listings: rpcData,
        }, {
          status: 200,
          headers: {
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
          },
        });
      }
    } catch {
      // Fallback to direct query
    }

    // Fallback direct query
    const { data: listingsData, error: listingsErr } = await supabase
      .from('listings')
      .select(`
        *,
        users_public!listings_owner_id_fkey (
          id,
          full_name,
          user_type,
          kyc_status,
          profile_picture
        )
      `)
      .eq('owner_id', owner.id)
      .neq('status', 'deleted')
      .order('created_at', { ascending: false });

    if (listingsErr) {
      console.error('[GET /api/owner/listings] Failed to fetch listings:', listingsErr);
      return NextResponse.json(
        { success: false, message: listingsErr.message || 'Failed to fetch inventory' },
        { status: 500 }
      );
    }

    const listingIds = (listingsData || []).map((l) => l.id);
    const todayStr = getTodayIST();
    const futureBookingsMap: Record<string, boolean> = {};
    const nextBookingDateMap: Record<string, string> = {};

    if (listingIds.length > 0) {
      const { data: bookingsData } = await supabase
        .from('bookings')
        .select('listing_id, start_date, end_date, status, booking_status')
        .in('listing_id', listingIds);

      const TERMINAL = ['CANCELLED', 'REJECTED', 'COMPLETED'];
      const IN_FLIGHT = ['IN_USE', 'IN_PROGRESS', 'DISPUTED', 'RETURNED'];

      for (const b of bookingsData || []) {
        const status = (b.status || '').toUpperCase();
        const bStatus = (b.booking_status || '').toUpperCase();

        if (TERMINAL.includes(status) || TERMINAL.includes(bStatus)) {
          continue;
        }

        const isFutureOrToday = b.end_date && b.end_date >= todayStr;
        const isInFlight = IN_FLIGHT.includes(status) || IN_FLIGHT.includes(bStatus);

        if (isFutureOrToday || isInFlight) {
          futureBookingsMap[b.listing_id] = true;
        }

        if (b.start_date && b.start_date >= todayStr) {
          if (!nextBookingDateMap[b.listing_id] || b.start_date < nextBookingDateMap[b.listing_id]) {
            nextBookingDateMap[b.listing_id] = b.start_date;
          }
        }
      }
    }

    const enriched = (listingsData || []).map((item) => {
      const rawStatus = (item.status || '').toLowerCase();
      const status = rawStatus || (item.is_published ? 'active' : 'draft');
      return {
        ...item,
        status,
        is_bookable: item.is_bookable !== false,
        has_future_bookings: Boolean(futureBookingsMap[item.id]),
        next_booking_date: nextBookingDateMap[item.id] || null,
      };
    });

    return NextResponse.json({
      success: true,
      listings: enriched,
    }, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      },
    });
  } catch (err: any) {
    console.error('[GET /api/owner/listings] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}
