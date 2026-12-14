import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireOwner } from '@/lib/requireOwner';
import { getTodayIST } from '@/utils/dateIST';
import { evaluateListingActivationGate, resolveListingStateCode } from '@/lib/compliance/gates';
import { draftListingSchema, formatZodIssueMessage, vehicleListingSchema } from '@/lib/validations/vehicleListing';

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
        { success: false, message: 'Failed to fetch inventory' },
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
      { success: false, message: 'Internal server error' },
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

    // 1. Determine intent (partial draft vs submission for verification) and validate
    const requestedPublish = body.publish === true || body.is_published === true;
    const schema = requestedPublish ? vehicleListingSchema : draftListingSchema;
    const validationResult = schema.safeParse(body);
    if (!validationResult.success) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of validationResult.error.issues) {
        const key = issue.path.join('.') || '_form';
        if (!fieldErrors[key]) fieldErrors[key] = [];
        fieldErrors[key].push(formatZodIssueMessage(issue));
      }
      const firstErrorMessage = validationResult.error.issues?.[0]
        ? formatZodIssueMessage(validationResult.error.issues[0])
        : 'Invalid vehicle listing data';
      return NextResponse.json(
        {
          success: false,
          message: firstErrorMessage,
          errors: fieldErrors,
        },
        { status: 400 }
      );
    }

    const validData = validationResult.data;

    // 2. Publication Gate & Verification Guard
    // Under platform rules, vehicles require administrative document verification before publishing
    const stateCode = resolveListingStateCode(validData.city || validData.location || '36');

    let isPublished = false;
    let status = 'draft';
    let isBookable = false;
    let gateReason: string | null = null;

    if (requestedPublish) {
      // Automatic initial publish is prevented; requires verification_status = 'VERIFIED'
      const gateResult = await evaluateListingActivationGate(owner.id, stateCode);
      if (!gateResult.allowed) {
        gateReason = gateResult.reason || 'KYC / Store compliance check pending.';
      } else {
        gateReason =
          'Vehicle listing requires platform administrative permit and document verification before it can be published live.';
      }
      isPublished = false;
      status = 'draft';
      isBookable = false;
    }

    // 3. Assemble Authoritative Listing Record
    // Partial drafts (requestedPublish === false) keep verification_status = null so they do not
    // pollute the admin verification queue until explicitly submitted for verification.
    const effectivePrice = Number(validData.price_per_day ?? 0);
    const effectiveDeposit = Number(validData.security_deposit ?? 0);
    const resolvedSelfDrivePrice =
      validData.self_drive_price_per_day ??
      (validData.driver_option !== 'with_driver' ? effectivePrice : null);
    const resolvedWithDriverPrice =
      validData.with_driver_price_per_day ??
      (validData.driver_option === 'with_driver' ? effectivePrice : null);
    const supabase = getSupabaseAdmin();
    const payload: Record<string, unknown> = {
      owner_id: owner.id,
      title: validData.title,
      description: validData.description ?? null,
      category: validData.category,
      type: validData.vehicle_subtype || validData.category,
      vehicle_subtype: validData.vehicle_subtype || null,
      seating_capacity: validData.seating_capacity ?? null,
      has_ac: validData.has_ac ?? true,
      driver_option: validData.driver_option ?? null,
      daily_km_limit: validData.daily_km_limit ?? null,
      extra_km_rate: validData.extra_km_rate ?? null,
      fuel_type: validData.fuel_type || null,
      transmission: validData.transmission || null,
      registration_number: validData.registration_number || null,
      permit_type: validData.permit_type || 'NOT_APPLICABLE',
      permit_expiry: validData.permit_expiry || null,
      insurance_expiry: validData.insurance_expiry || null,
      fitness_expiry: validData.fitness_expiry || null,
      verification_status: requestedPublish ? 'PENDING' : null, // Security: owners cannot self-verify; drafts stay out of admin queue
      price_per_day: effectivePrice,
      security_deposit: effectiveDeposit,
      offers_self_drive: validData.offers_self_drive ?? (validData.driver_option === 'self_drive' || validData.driver_option === 'both'),
      offers_with_driver: validData.offers_with_driver ?? (validData.driver_option === 'with_driver' || validData.driver_option === 'both'),
      self_drive_price_per_day: resolvedSelfDrivePrice,
      with_driver_price_per_day: resolvedWithDriverPrice,
      driver_notes: validData.driver_notes ?? null,
      self_drive_rate_paise:
        validData.self_drive_rate_paise != null
          ? validData.self_drive_rate_paise
          : Math.round(Number(resolvedSelfDrivePrice ?? effectivePrice) * 100),
      with_driver_rate_paise:
        validData.with_driver_rate_paise != null
          ? validData.with_driver_rate_paise
          : Math.round(Number(resolvedWithDriverPrice ?? Math.round(effectivePrice * 1.35)) * 100),
      deposit_paise:
        validData.deposit_paise != null
          ? validData.deposit_paise
          : Math.round(effectiveDeposit * 100),
      min_rental_days:
        body.min_rental_days !== undefined && !isNaN(Number(body.min_rental_days)) && Number(body.min_rental_days) >= 1
          ? Number(body.min_rental_days)
          : 1,
      advance_pct: 0.20,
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
      images: validData.images ?? [],
    };

    const { data: newListing, error: insertErr } = await supabase
      .from('listings')
      .insert(payload)
      .select('*')
      .single();

    if (insertErr) {
      console.error('[POST /api/owner/listings] Insert error:', insertErr);
      return NextResponse.json(
        { success: false, message: 'Failed to create listing in database.' },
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
      { success: false, message: 'Internal server error' },
      { status: 500 }
    );
  }
}

