// src/app/api/payments/quote/route.ts
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyAndParseToken } from '@/utils/jwt';
import { getSupabaseServerClient } from '@/lib/supabase';
import { resolveServerAuthSession } from '@/lib/auth';
import { calcQuotePhase1 } from '@/lib/pricing';
import { isDateInPastIST } from '@/lib/date-utils';

export async function GET(req: Request) {
  try {
    // 0. Launch Mode Check: Fail-closed (explicit opt-in to ONLINE_CHECKOUT or TRANSACTIONAL required)
    if (process.env.LAUNCH_MODE !== 'ONLINE_CHECKOUT' && process.env.LAUNCH_MODE !== 'TRANSACTIONAL') {
      return NextResponse.json(
        { error: 'Forbidden', message: 'Direct online checkout is disabled in enquiry mode. Please submit a booking enquiry.', code: 'CHECKOUT_DISABLED' },
        { status: 403 }
      );
    }

    // 1. Authenticate user (Bearer token first, else httpOnly cookie / @supabase/ssr session)
    const authHeader = req.headers.get('Authorization');
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader?.split(' ')[1];
    let userId: string | null = null;
    let token = '';

    if (bearerToken) {
      const userClaims = await verifyAndParseToken(bearerToken);
      if (!userClaims?.sub) {
        return NextResponse.json({ error: 'Unauthorized', message: 'Invalid or expired token' }, { status: 401 });
      }
      userId = userClaims.sub;
      token = bearerToken;
    } else {
      let ssrSession = null;
      try {
        ssrSession = await resolveServerAuthSession();
      } catch {
        ssrSession = null;
      }
      if (!ssrSession?.userId) {
        return NextResponse.json({ error: 'Unauthorized', message: 'Authentication required' }, { status: 401 });
      }
      userId = ssrSession.userId;
      token = ssrSession.token || '';
    }

    // Verify caller account is active in public.users before allowing quote/booking_intent persistence
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      const adminUserClient = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL,
        process.env.SUPABASE_SERVICE_ROLE_KEY
      );
      const { data: activeUser, error: activeUserErr } = await adminUserClient
        .from('users')
        .select('is_active')
        .eq('id', userId)
        .maybeSingle();
      if (
        activeUserErr ||
        !activeUser ||
        activeUser.is_active === false ||
        activeUser.is_active === null
      ) {
        return NextResponse.json(
          { error: 'Forbidden', message: 'User account is deactivated or unavailable' },
          { status: 403 }
        );
      }
    }

    // 2. Parse query parameters
    const { searchParams } = new URL(req.url);
    const listingId = searchParams.get('listingId');
    const startDateStr = searchParams.get('startDate');
    const endDateStr = searchParams.get('endDate');
    const advancePctParam = searchParams.get('advancePct');

    if (!listingId || !startDateStr || !endDateStr) {
      return NextResponse.json({ error: 'Bad Request', message: 'listingId, startDate, and endDate are required' }, { status: 400 });
    }

    // Parse dates
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return NextResponse.json({ error: 'Bad Request', message: 'Invalid date format' }, { status: 400 });
    }

    // Past Date Validation (RNT-03: IST calendar day normalization)
    if (isDateInPastIST(startDateStr)) {
      return NextResponse.json({ 
        error: 'Conflict', 
        message: 'Selected start date is in the past. Please select a future date.' 
      }, { status: 409 });
    }

    const diffTime = end.getTime() - start.getTime();
    const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    if (days < 1) {
      return NextResponse.json({ error: 'Bad Request', message: 'End date must be after start date' }, { status: 400 });
    }

    // 3. Initialize Supabase client
    const supabase = getSupabaseServerClient(token);

    // Self-Booking Validation & lifecycle check (using admin client to prevent RLS masking archived listings as 404)
    let listing: any = null;
    let listingError: any = null;

    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const admin = createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL!,
          process.env.SUPABASE_SERVICE_ROLE_KEY
        );
        const adminRes = await admin
          .from('listings')
          .select('*')
          .eq('id', listingId)
          .maybeSingle();
        listing = adminRes.data;
        listingError = adminRes.error;
      } catch {
        // Fall back to user client
      }
    }

    if (!listing && !listingError) {
      const userRes = await supabase
        .from('listings')
        .select('*')
        .eq('id', listingId)
        .maybeSingle();
      listing = userRes.data;
      listingError = userRes.error;
    }

    if (listingError || !listing) {
      return NextResponse.json({ error: 'Not Found', message: 'Listing not found' }, { status: 404 });
    }

    if (listing.owner_id === userId) {
      return NextResponse.json({ 
        error: 'Conflict', 
        message: 'You cannot book your own listing.' 
      }, { status: 409 });
    }

    if (
      listing.status === 'archived' ||
      listing.status === 'deleted' ||
      listing.is_bookable === false ||
      !listing.is_published
    ) {
      return NextResponse.json({ 
        error: 'Conflict', 
        message: 'This item is no longer available for new bookings.' 
      }, { status: 409 });
    }

    // Compliance Checkout Gate Evaluation
    const { evaluateCheckoutGate } = await import('@/lib/compliance/gates');
    const checkoutGate = await evaluateCheckoutGate({
      ownerId: listing.owner_id,
      listingId: listing.id,
      listingStateCode: listing.state || listing.location,
      paymentModel: listing.payment_model,
    });

    if (!checkoutGate.allowed) {
      return NextResponse.json({
        error: 'ComplianceGateBlocked',
        message: checkoutGate.reason,
      }, { status: 409 });
    }

    const activeFleetUnits =
      typeof listing.fleet_active_units === 'number' ? listing.fleet_active_units : 1;

    if (activeFleetUnits <= 0) {
      return NextResponse.json(
        { error: 'Conflict', message: 'No active verified vehicles are available in this fleet.' },
        { status: 409 }
      );
    }

    // [) end-exclusive booking semantics: last occupied night is endDate - 1 day
    const lastOccupiedDateStr =
      endDateStr > startDateStr
        ? new Date(new Date(`${endDateStr}T00:00:00.000Z`).getTime() - 86_400_000)
            .toISOString()
            .slice(0, 10)
        : startDateStr;

    let availabilityVerifiedByRpc = false;
    if (typeof (supabase as any).rpc === 'function') {
      const { data: unavailableRanges, error: rpcError } = await (supabase as any).rpc(
        'get_listing_unavailable_ranges',
        {
          p_listing_id: listingId,
          p_from_date: startDateStr,
          p_to_date: lastOccupiedDateStr,
          p_quantity: 1,
        }
      );

      if (!rpcError && Array.isArray(unavailableRanges)) {
        availabilityVerifiedByRpc = true;
        if (unavailableRanges.length > 0) {
          return NextResponse.json(
            {
              error: 'Conflict',
              message: 'Selected dates are not available for this vehicle fleet.',
            },
            { status: 409 }
          );
        }
      } else if (rpcError) {
        const msg = String(rpcError.message || '').toLowerCase();
        const isMissingFn =
          rpcError.code === 'PGRST202' ||
          rpcError.code === '42883' ||
          msg.includes('could not find the function');
        if (!isMissingFn) {
          console.error('[quote-api] get_listing_unavailable_ranges RPC failed:', rpcError);
          return NextResponse.json(
            {
              error: 'ServiceUnavailable',
              message: 'Unable to verify vehicle availability. Please retry.',
            },
            { status: 503 }
          );
        }
      }
    }

    if (!availabilityVerifiedByRpc) {
      const bookingOverlapFilter =
        startDateStr === endDateStr
          ? `and(start_date.lte.${startDateStr},end_date.gt.${startDateStr})`
          : `and(start_date.lt.${endDateStr},end_date.gt.${startDateStr})`;

      const { data: overlappingBookings, error: overlapError } = await supabase
        .from('bookings')
        .select('id, start_date, end_date, status, booking_status, lock_expires_at, units_requested')
        .eq('listing_id', listingId)
        .in('status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED', 'PENDING_PAYMENT'])
        .or(bookingOverlapFilter);

      if (overlapError) {
        console.error('[quote-api] Overlapping bookings query failed:', overlapError);
        return NextResponse.json(
          { error: 'ServiceUnavailable', message: 'Unable to verify vehicle availability. Please retry.' },
          { status: 503 }
        );
      }

      const { data: blockedDates, error: blockedError } = await supabase
        .from('blocked_dates')
        .select('id, start_date, end_date, units_blocked')
        .eq('listing_id', listingId)
        .neq('reason', 'BOOKING')
        .or(`and(start_date.lte.${lastOccupiedDateStr},end_date.gte.${startDateStr})`);

      if (blockedError) {
        console.error('[quote-api] Blocked dates query failed:', blockedError);
        return NextResponse.json(
          { error: 'ServiceUnavailable', message: 'Unable to verify owner availability. Please retry.' },
          { status: 503 }
        );
      }

      const nowMs = Date.now();
      const activeBookings = (overlappingBookings || []).filter((b: any) => {
        const st = String(b?.status || b?.booking_status || '').toUpperCase();
        if (st === 'PENDING_PAYMENT') {
          return b?.lock_expires_at && new Date(b.lock_expires_at).getTime() > nowMs;
        }
        return ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'RETURNED'].includes(st);
      });

      const startMs = new Date(`${startDateStr}T00:00:00.000Z`).getTime();
      const endMs = new Date(`${lastOccupiedDateStr}T00:00:00.000Z`).getTime();
      for (let t = startMs, guard = 0; t <= endMs && guard < 366; t += 86_400_000, guard++) {
        const dayStr = new Date(t).toISOString().slice(0, 10);
        const bookedOnDay = activeBookings.reduce((sum: number, b: any) => {
          const bStart = String(b.start_date || '');
          const bEnd = String(b.end_date || '');
          const occupies =
            bStart === bEnd ? bStart === dayStr : bStart <= dayStr && bEnd > dayStr;
          return occupies ? sum + Math.max(1, Number(b?.units_requested ?? 1)) : sum;
        }, 0);

        const blockedOnDay = (blockedDates || []).reduce((sum: number, blk: any) => {
          const mStart = String(blk.start_date || '');
          const mEnd = String(blk.end_date || '');
          return mStart <= dayStr && mEnd >= dayStr
            ? sum + Math.max(1, Number(blk?.units_blocked ?? 1))
            : sum;
        }, 0);

        if (bookedOnDay + blockedOnDay >= activeFleetUnits) {
          return NextResponse.json(
            {
              error: 'Conflict',
              message: 'Selected dates are not available for this vehicle fleet.',
            },
            { status: 409 }
          );
        }
      }
    }

    // 4. Fetch feature flags
    const { data: flags, error: flagsError } = await supabase
      .from('feature_flags')
      .select('*')
      .eq('id', 'GLOBAL_FLAGS')
      .maybeSingle();

    if (flagsError) {
      console.error('[quote-api] Failed to fetch feature flags:', flagsError);
    }

    // Resolve security deposit collection flag
    const depositsEnabled = flags ? flags.deposits_enabled : false;
    const securityDeposit = (depositsEnabled && listing.security_deposit)
      ? Number(listing.security_deposit)
      : 0;

    // 5. Resolve advance percentage minimum
    const { data: advanceRule, error: rpcError } = await supabase.rpc('get_advance_percent', {
      p_category_name: listing.category,
      p_city_name: listing.city || null,
      p_owner_id: listing.owner_id || null
    });

    if (rpcError) {
      console.error('[quote-api] RPC get_advance_percent failed:', rpcError);
    }

    const minPct = advanceRule ? (Number(advanceRule) / 100) : 0.20;

    // Handle user selected advance percentage, clamping to minimum rule
    let inputPct = advancePctParam ? parseFloat(advancePctParam) : minPct;
    if (isNaN(inputPct)) {
      inputPct = minPct;
    }
    const finalPct = Math.max(minPct, Math.min(1.0, inputPct));

    // Resolve rental mode and daily pricing for cars
    const rentalModeParam = searchParams.get('rentalMode') || searchParams.get('rental_mode');
    const isCar = listing.category && ['cars', 'car'].includes(listing.category.toLowerCase());
    let resolvedRentalMode: string | null = null;
    let pricePerDay = Number(listing.price_per_day || 0);

    if (isCar) {
      if (!rentalModeParam) {
        return NextResponse.json({
          error: 'Bad Request',
          message: 'Rental mode is required for car bookings (SELF_DRIVE or WITH_DRIVER)'
        }, { status: 400 });
      }

      const mode = rentalModeParam.toUpperCase();
      if (mode !== 'SELF_DRIVE' && mode !== 'WITH_DRIVER') {
        return NextResponse.json({
          error: 'Bad Request',
          message: 'Invalid rental mode. Must be SELF_DRIVE or WITH_DRIVER'
        }, { status: 400 });
      }

      if (mode === 'SELF_DRIVE') {
        if (!listing.offers_self_drive) {
          return NextResponse.json({
            error: 'Conflict',
            message: 'This car does not offer self drive'
          }, { status: 409 });
        }
        pricePerDay = Number(listing.self_drive_price_per_day || listing.price_per_day || 0);
      } else if (mode === 'WITH_DRIVER') {
        if (!listing.offers_with_driver) {
          return NextResponse.json({
            error: 'Conflict',
            message: 'This car does not offer with driver'
          }, { status: 409 });
        }
        pricePerDay = Number(listing.with_driver_price_per_day || listing.price_per_day || 0);
      }
      resolvedRentalMode = mode;
    }

    // 6. Generate Quote
    const baseRental = pricePerDay * days;
    const quote = calcQuotePhase1(baseRental, securityDeposit, finalPct);

    // 7. Persist booking intent (draft)
    const { data: intent, error: intentError } = await supabase
      .from('booking_intents')
      .insert({
        renter_id: userId,
        listing_id: listingId,
        start_date: startDateStr,
        end_date: endDateStr,
        total_days: days,
        rental_amount: quote.base,
        security_deposit: quote.deposit,
        total_amount: quote.total,
        advance_pct: finalPct,
        rental_mode: resolvedRentalMode,
        status: 'draft'
      })
      .select()
      .single();

    if (intentError || !intent) {
      console.error('[quote-api] Failed to save booking intent:', intentError);
      return NextResponse.json({ error: 'Internal Server Error', message: 'Failed to persist price quote' }, { status: 500 });
    }

    const expiresAt = new Date(new Date().getTime() + 15 * 60 * 1000).toISOString();

    // 8. Return response matching legacy Spring Boot model
    return NextResponse.json({
      quote_id: intent.id,
      pricing_version: 'v1',
      expires_at: expiresAt,
      base_rental: quote.base,
      platform_fee: quote.platformFee,
      gst: quote.gst,
      deposit: quote.deposit,
      advance_due: quote.advanceDue,
      remaining_due: quote.remainingDue,
      total_amount: quote.total,
      rental_mode: resolvedRentalMode,
      policy_version: '3-tier'
    });

  } catch (err: any) {
    console.error('[quote-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'An unexpected error occurred' }, { status: 500 });
  }
}
