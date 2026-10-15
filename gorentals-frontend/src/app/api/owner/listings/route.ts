import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireOwner } from '@/lib/requireOwner';
import { getTodayIST } from '@/utils/dateIST';
import { evaluateListingActivationGate, resolveListingStateCode } from '@/lib/compliance/gates';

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

export async function POST(req: NextRequest) {
  try {
    const owner = await requireOwner(req);
    if (!owner) {
      return NextResponse.json(
        { success: false, message: 'Unauthenticated or unauthorized context' },
        { status: 401 }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON request payload' },
        { status: 400 }
      );
    }

    // 1. Strict Category Domain Gate (Cameras & Event Equipment ONLY)
    const rawCategory = (body.category || '').toString().trim().toLowerCase();
    const ALLOWED_CATEGORIES = ['cameras', 'events'];
    if (!ALLOWED_CATEGORIES.includes(rawCategory)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Only Cameras & Event Equipment listings are allowed at this stage. Vehicles are currently restricted pending regulatory approval.',
        },
        { status: 400 }
      );
    }

    // 2. Validate Title (3-120 chars)
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (title.length < 3 || title.length > 120) {
      return NextResponse.json(
        { success: false, message: 'Listing title must be between 3 and 120 characters.' },
        { status: 400 }
      );
    }

    // 3. Validate Description (min 20 chars)
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length < 20) {
      return NextResponse.json(
        { success: false, message: 'Listing description must be at least 20 characters to describe condition and inclusions.' },
        { status: 400 }
      );
    }

    // 4. Validate Pricing & Security Deposit
    const pricePerDay = Number(body.price_per_day ?? body.pricePerDay);
    if (isNaN(pricePerDay) || pricePerDay <= 0 || pricePerDay > 10_000_000) {
      return NextResponse.json(
        { success: false, message: 'Daily rental price must be a positive amount up to ₹1,00,00,000.' },
        { status: 400 }
      );
    }

    const securityDeposit = Number(body.security_deposit ?? body.securityDeposit ?? 0);
    if (isNaN(securityDeposit) || securityDeposit < 0 || securityDeposit > 10_000_000) {
      return NextResponse.json(
        { success: false, message: 'Security deposit must be a valid non-negative amount.' },
        { status: 400 }
      );
    }

    if (rawCategory === 'cameras' && securityDeposit <= 0) {
      return NextResponse.json(
        { success: false, message: 'Camera listings require a refundable security deposit greater than ₹0.' },
        { status: 400 }
      );
    }

    // 5. Validate Images (1-5 photos required)
    const images = Array.isArray(body.images) ? body.images.filter((img: any) => typeof img === 'string' && img.trim().length > 0) : [];
    if (images.length === 0 || images.length > 5) {
      return NextResponse.json(
        { success: false, message: 'Please provide between 1 and 5 listing photos.' },
        { status: 400 }
      );
    }

    // 6. Handle Activation Gate & Publication Status
    const requestedPublish = body.publish === true || body.is_published === true;
    const stateCode = resolveListingStateCode(body.state || body.location || '36');

    let isPublished = false;
    let status = 'draft';
    let isBookable = false;
    let gateReason: string | null = null;

    if (requestedPublish) {
      const gateResult = await evaluateListingActivationGate(owner.id, stateCode);
      if (gateResult.allowed) {
        isPublished = true;
        status = 'active';
        isBookable = true;
      } else {
        // Fallback to draft when gate is not passed
        isPublished = false;
        status = 'draft';
        isBookable = false;
        gateReason = gateResult.reason || 'Compliance verification required before publishing.';
      }
    }

    // 7. Assemble Authoritative Listing Record
    const supabase = getSupabaseAdmin();
    const payload: Record<string, unknown> = {
      owner_id: owner.id,
      title,
      description,
      category: rawCategory,
      type: body.subcategory || body.type || (rawCategory === 'cameras' ? 'Cameras' : 'Events'),
      price_per_day: pricePerDay,
      security_deposit: securityDeposit,
      is_available: true,
      is_published: isPublished,
      status,
      is_bookable: isBookable,
      location: body.location || null,
      city: body.city || null,
      state: body.state || null,
      map_url: body.map_url || null,
      latitude: body.latitude !== undefined && body.latitude !== null ? Number(body.latitude) : null,
      longitude: body.longitude !== undefined && body.longitude !== null ? Number(body.longitude) : null,
      formatted_address: body.formatted_address || null,
      place_id: body.place_id || null,
      locality: body.locality || null,
      postal_code: body.postal_code || body.pincode || null,
      landmark: body.landmark || null,
      address_source: body.address_source || 'manual',
      is_address_verified: Boolean(body.is_address_verified),
      address_verified_at: body.is_address_verified ? new Date().toISOString() : null,
      specifications: body.specifications && typeof body.specifications === 'object' ? body.specifications : null,
      images,
    };

    const { data: newListing, error: insertErr } = await supabase
      .from('listings')
      .insert(payload)
      .select('*')
      .single();

    if (insertErr) {
      console.error('[POST /api/owner/listings] Insert error:', insertErr);
      return NextResponse.json(
        { success: false, message: insertErr.message || 'Failed to create listing in database.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        listing: newListing,
        published: isPublished,
        gateReason,
        message: isPublished
          ? 'Listing published successfully!'
          : (gateReason
              ? `Listing saved as draft. Activation gate not passed: ${gateReason}`
              : 'Listing saved as draft.'),
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error('[POST /api/owner/listings] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Internal server error' },
      { status: 500 }
    );
  }
}

