import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createApiHandler } from '@/lib/api/createApiHandler';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { getPlatformLaunchState } from '@/lib/compliance/launchState';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const lockRequestSchema = z
  .object({
    listingId: z.string().uuid().optional(),
    listing_id: z.string().uuid().optional(),
    rentalMode: z.enum(['SELF_DRIVE', 'WITH_DRIVER']).optional(),
    rental_mode: z.enum(['SELF_DRIVE', 'WITH_DRIVER']).optional(),
    startDate: z.string().regex(isoDateRegex, 'startDate must be YYYY-MM-DD').optional(),
    start_date: z.string().regex(isoDateRegex, 'start_date must be YYYY-MM-DD').optional(),
    endDate: z.string().regex(isoDateRegex, 'endDate must be YYYY-MM-DD').optional(),
    end_date: z.string().regex(isoDateRegex, 'end_date must be YYYY-MM-DD').optional(),
    lockMinutes: z.number().int().min(1).max(60).optional(),
    lock_minutes: z.number().int().min(1).max(60).optional(),
  })
  .transform((val) => ({
    listingId: val.listingId ?? val.listing_id ?? '',
    rentalMode: val.rentalMode ?? val.rental_mode,
    startDate: val.startDate ?? val.start_date ?? '',
    endDate: val.endDate ?? val.end_date ?? '',
    lockMinutes: Math.min(15, Math.max(5, val.lockMinutes ?? val.lock_minutes ?? 10)),
  }))
  .refine((val) => z.string().uuid().safeParse(val.listingId).success, {
    message: 'Valid listingId is required',
  })
  .refine((val) => val.rentalMode === 'SELF_DRIVE' || val.rentalMode === 'WITH_DRIVER', {
    message: 'rentalMode must be SELF_DRIVE or WITH_DRIVER',
  })
  .refine((val) => isoDateRegex.test(val.startDate) && isoDateRegex.test(val.endDate), {
    message: 'Valid startDate and endDate (YYYY-MM-DD) are required',
  });

function mapRpcErrorStatus(code?: string): number {
  switch (code) {
    case 'UNAUTHORIZED':
      return 401;
    case 'SELF_BOOKING':
    case 'MODE_NOT_ALLOWED':
    case 'LISTING_NOT_ELIGIBLE':
      return 403;
    case 'DATES_CONFLICT':
    case 'DATE_CONFLICT':
    case 'BLOCKED_DATES':
    case 'OWNER_BLOCKED':
    case 'BOOKING_CONFLICT':
    case 'CONFLICT':
    case 'INSUFFICIENT_CAPACITY':
    case 'NO_ACTIVE_UNITS':
      return 409;
    default:
      return 400;
  }
}

export const POST = createApiHandler({
  auth: {},
  bodySchema: lockRequestSchema,
  handler: async ({ session, body }) => {
    const launchState = await getPlatformLaunchState();
    if (!launchState.bookingsEnabled && !launchState.paymentsEnabled) {
      return NextResponse.json(
        {
          success: false,
          error: 'Online booking locks are currently disabled. Please submit a booking enquiry.',
          code: 'ONLINE_CHECKOUT_DISABLED',
        },
        { status: 503 }
      );
    }

    const userId = session!.userId;
    const supabaseAdmin = getSupabaseAdminClient();

    const { data: listing, error: listingErr } = await supabaseAdmin
      .from('listings')
      .select(
        'id, owner_id, status, is_published, is_available, is_bookable, verification_status, owner_kyc_eligible, fleet_active_units'
      )
      .eq('id', body.listingId)
      .maybeSingle();

    if (listingErr) {
      console.error('[bookings/lock] Listing lookup failed:', listingErr);
      return NextResponse.json(
        { success: false, error: 'Failed to validate listing', code: 'LISTING_LOOKUP_FAILED' },
        { status: 500 }
      );
    }

    if (!listing) {
      return NextResponse.json(
        { success: false, error: 'Listing not found', code: 'LISTING_NOT_FOUND' },
        { status: 400 }
      );
    }

    if (listing.owner_id === userId) {
      return NextResponse.json(
        { success: false, error: 'You cannot book your own listing', code: 'SELF_BOOKING' },
        { status: 403 }
      );
    }

    const isEligible =
      listing.status === 'active' &&
      listing.is_published === true &&
      listing.is_available === true &&
      listing.is_bookable === true &&
      listing.verification_status === 'VERIFIED' &&
      listing.owner_kyc_eligible === true;

    if (!isEligible) {
      return NextResponse.json(
        {
          success: false,
          error: 'Listing is not currently eligible for booking',
          code: 'LISTING_NOT_ELIGIBLE',
        },
        { status: 403 }
      );
    }

    if (typeof listing.fleet_active_units === 'number' && listing.fleet_active_units <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'No verified active vehicles are available in this fleet',
          code: 'NO_ACTIVE_UNITS',
        },
        { status: 409 }
      );
    }

    const { data: rpcData, error: rpcError } = await supabaseAdmin.rpc('acquire_booking_lock', {
      p_listing_id: body.listingId,
      p_rental_mode: body.rentalMode,
      p_start_date: body.startDate,
      p_end_date: body.endDate,
      p_lock_minutes: body.lockMinutes,
      p_renter_id: userId,
      p_quantity: 1,
    });

    if (rpcError) {
      console.error('[bookings/lock] acquire_booking_lock RPC error:', rpcError);
      return NextResponse.json(
        { success: false, error: 'Failed to acquire booking lock', code: 'LOCK_RPC_ERROR' },
        { status: 500 }
      );
    }

    if (!rpcData || !rpcData.success) {
      const code = typeof rpcData?.code === 'string' ? rpcData.code : 'LOCK_FAILED';
      const status = mapRpcErrorStatus(code);
      return NextResponse.json(
        {
          success: false,
          error: rpcData?.message || 'Unable to lock selected dates',
          code,
        },
        { status }
      );
    }

    return NextResponse.json({
      ...rpcData,
      success: true,
      bookingId: rpcData.booking_id,
      lockExpiresAt: rpcData.lock_expires_at,
      pricing: {
        totalTripPaise: rpcData.total_trip_paise ?? null,
        advanceAmountPaise: rpcData.advance_amount_paise ?? null,
        balanceHandoverPaise: rpcData.balance_handover_paise ?? null,
        depositPaise: rpcData.deposit_paise ?? null,
        platformFeePaise: rpcData.platform_fee_paise ?? null,
      },
    });
  },
});
