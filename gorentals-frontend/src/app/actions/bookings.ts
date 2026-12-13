'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken } from '@/utils/jwt';
import { isDateInPastIST } from '@/lib/date-utils';
import { resolveImageUrl } from '@/lib/utils';
import { isPendingReviewStatus, isCanonicalActiveStatus } from '@/constants/bookingStatus';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
}

async function resolveBookingsCaller(): Promise<{
  token: string;
  claims: { sub: string; email?: string; role?: string } | null;
}> {
  const cookieToken = await getAuthToken();
  if (cookieToken) {
    const claims = await verifyAndParseToken(cookieToken);
    return { token: cookieToken, claims: claims as any };
  }
  try {
    const { resolveServerAuthSession } = await import('@/lib/auth');
    const ssrSession = await resolveServerAuthSession();
    if (ssrSession?.userId) {
      let role = String(
        ssrSession.verifiedPayload?.user_type || ssrSession.verifiedPayload?.role || ''
      )
        .replace(/^ROLE_/, '')
        .toUpperCase();
      if (!role) {
        try {
          const adminClient = getSupabaseAdminClient();
          const { data: dbUser } = await adminClient
            .from('users')
            .select('user_type')
            .eq('id', ssrSession.userId)
            .maybeSingle();
          if (dbUser?.user_type) {
            role = String(dbUser.user_type).replace(/^ROLE_/, '').toUpperCase();
          }
        } catch {}
      }
      return {
        token: ssrSession.token || '',
        claims: {
          sub: ssrSession.userId,
          email: ssrSession.email,
          role,
        },
      };
    }
  } catch {
    // ignore outside request context
  }
  return { token: '', claims: null };
}

export interface CreateBookingInput {
  listingId: string;
  startDate: string;
  endDate: string;
  quoteId?: string;
  rentalMode?: string;
  paymentModel?: string;
}

export async function createBookingAction(request: CreateBookingInput) {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED', code: 'UNAUTHORIZED' };

    // Launch Mode Check: Fail-closed (explicit opt-in to ONLINE_CHECKOUT or TRANSACTIONAL required)
    if (process.env.LAUNCH_MODE !== 'ONLINE_CHECKOUT' && process.env.LAUNCH_MODE !== 'TRANSACTIONAL') {
      return { error: 'Direct online checkout is disabled. Please submit a booking enquiry.', code: 'CHECKOUT_DISABLED' };
    }

    // Validation: Payment model invariant (Phase 1 is strictly OWNER_COLLECTS)
    const effectivePaymentModel = request.paymentModel || 'OWNER_COLLECTS';
    if (effectivePaymentModel !== 'OWNER_COLLECTS') {
      return { error: 'Phase 1 pilot strictly restricted to OWNER_COLLECTS', code: 'INVALID_PAYMENT_MODEL' };
    }

    const supabase = getSupabaseServerClient(token);

    // Past date check (RNT-03: IST calendar day normalization)
    if (isDateInPastIST(request.startDate)) {
      return { error: 'Selected start date is in the past. Please select a future date.', code: 'INVALID_DATE' };
    }

    // Fetch listing for self-booking and lifecycle availability check
    let listing: any = null;
    let listingError: any = null;

    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('listings')
          .select('owner_id, status, is_bookable, is_published, is_available, state, location, city, price_per_day, security_deposit')
          .eq('id', request.listingId)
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
        .select('owner_id, status, is_bookable, is_published, is_available, state, location, city, price_per_day, security_deposit')
        .eq('id', request.listingId)
        .maybeSingle();
      listing = userRes.data;
      listingError = userRes.error;
    }

    if (listingError || !listing) {
      return { error: 'Listing not found', code: 'NOT_FOUND' };
    }

    if (listing.owner_id === claims.sub) {
      return { error: 'You cannot book your own listing.', code: 'SELF_BOOKING' };
    }

    if (
      listing.status === 'archived' ||
      listing.status === 'deleted' ||
      listing.is_bookable === false ||
      !listing.is_published
    ) {
      return { error: 'This item is no longer available for new bookings.', code: 'LISTING_NOT_ACTIVE' };
    }

    // Pilot Zone Guard: Listing must be located in Hyderabad
    const listingCity = (listing.city || listing.location || '').toLowerCase();
    if (listing.city && listing.city.toLowerCase() !== 'hyderabad' && !listingCity.includes('hyderabad')) {
      return { error: 'Listing is located outside the Hyderabad pilot zone', code: 'OUTSIDE_PILOT_ZONE' };
    }

    // Compliance Checkout Gate Evaluation
    const { evaluateCheckoutGate } = await import('@/lib/compliance/gates');
    const gateResult = await evaluateCheckoutGate({
      ownerId: listing.owner_id,
      listingId: request.listingId,
      listingStateCode: listing.state || listing.location,
      paymentModel: effectivePaymentModel,
    });

    if (!gateResult.allowed) {
      return { error: `Booking blocked: ${gateResult.reason}`, code: 'COMPLIANCE_BLOCKED' };
    }

    const admin = getSupabaseAdminClient();

    // Ensure valid quote intent exists for create_booking_transaction RPC
    let quoteId = request.quoteId;
    if (!quoteId) {
      const dailyPrice = Number(listing.price_per_day || 0);
      const startMs = new Date(request.startDate).getTime();
      const endMs = new Date(request.endDate).getTime();
      const days = Math.max(1, Math.round((endMs - startMs) / (1000 * 60 * 60 * 24)));
      const rentalAmount = dailyPrice * days;
      const deposit = Number(listing.security_deposit || 0);
      const total = rentalAmount;

      const { data: intentData } = await admin
        .from('booking_intents')
        .insert({
          renter_id: claims.sub,
          listing_id: request.listingId,
          start_date: request.startDate,
          end_date: request.endDate,
          rental_amount: rentalAmount,
          security_deposit: deposit,
          total_amount: total,
          advance_pct: 0,
          status: 'draft',
          rental_mode: request.rentalMode || 'SELF_DRIVE',
          created_at: new Date().toISOString()
        })
        .select('id')
        .maybeSingle();

      if (intentData?.id) {
        quoteId = intentData.id;
      }
    }

    // Atomically create or resume booking via create_booking_transaction RPC
    // Postgres advisory xact lock on (listing_id + date_range) inside the RPC prevents concurrent duplicate creation
    const { data, error } = await admin.rpc('create_booking_transaction', {
      p_renter_id: claims.sub,
      p_listing_id: request.listingId,
      p_start_date: request.startDate,
      p_end_date: request.endDate,
      p_quote_id: quoteId
    });

    if (error) {
      console.error('[createBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to create booking', code: 'DATABASE_ERROR' };
    }

    revalidatePath('/my-rentals');

    // Notify the listing owner about the new booking request
    try {
      const adminClient = getSupabaseAdminClient();
      const { data: listingData } = await adminClient
        .from('listings')
        .select('owner_id, title')
        .eq('id', request.listingId)
        .maybeSingle();

      if (listingData?.owner_id) {
        await adminClient.from('notifications').insert({
          user_id: listingData.owner_id,
          title: 'New Booking Request',
          message: `A renter has initiated a booking for "${listingData.title}". Awaiting your acceptance.`,
          type: 'BOOKING',
          is_read: false,
        });
      }
    } catch (notifErr) {
      console.warn('[createBookingAction] Notification insert failed:', notifErr);
    }

    const totalRentalPaise = Math.round(Number(data.rental_amount || 0) * 100);
    const depositPaise = Math.round(Number(data.security_deposit || 0) * 100);

    return {
      success: true,
      bookingId: data.id,
      status: data.status || 'PENDING',
      totalRentalPaise,
      depositPaise,
      paymentModel: data.payment_model || 'OWNER_COLLECTS',
      handoverOtp: data.handover_otp,
      data
    };
  } catch (err) {
    console.error('[createBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to create booking', code: 'UNEXPECTED_ERROR' };
  }
}

export interface BookingActionResult<T = any> {
  success: boolean;
  code?: string;
  message?: string;
  data?: T;
  error?: string; // Backwards-compatible for callers expecting res.error
  bookingId?: string;
  status?: string;
  reservedDates?: string[];
  vehicleRegistrationNumber?: string;
  plateType?: string;
  allocatedAt?: string;
  paymentStatus?: string;
  depositStatus?: string;
  balanceDuePaise?: number;
  escrowStatus?: string;
  handoverTimestamp?: string;
  unblockedDates?: boolean;
  damageClaimStatus?: string;
}

function classifyBookingError(error: any): { code: string; message: string } {
  if (!error) return { code: 'UNKNOWN_ERROR', message: 'An unexpected error occurred.' };
  const msg = String(error.message || '');
  const code = String(error.code || '');

  if (code === 'PGRST202') {
    return {
      code: 'SCHEMA_CACHE_ERROR',
      message: 'Database service is synchronizing. Please retry in a few seconds.'
    };
  }
  if (code === 'P0001' || msg.toLowerCase().includes('booking not found')) {
    return {
      code: 'NOT_FOUND',
      message: 'Booking request not found or has already expired.'
    };
  }
  if (msg.toLowerCase().includes('only the listing owner') || msg.toLowerCase().includes('not authorized')) {
    return {
      code: 'FORBIDDEN',
      message: 'You are not authorized to manage this booking.'
    };
  }
  if (msg.toLowerCase().includes('invalid booking transition')) {
    return {
      code: 'INVALID_TRANSITION',
      message: 'This booking cannot be transitioned from its current status.'
    };
  }
  if (
    code === '23505' ||
    code === '23P01' ||
    msg.toLowerCase().includes('conflict') ||
    msg.toLowerCase().includes('blocked date') ||
    msg.toLowerCase().includes('exclude_overlapping_dates') ||
    msg.toLowerCase().includes('prevent_overlapping_unit_bookings') ||
    msg.toLowerCase().includes('exclude_overlapping_unit_blocks') ||
    msg.toLowerCase().includes('insufficient fleet capacity') ||
    msg.includes('CAPACITY_BELOW_COMMITTED_BOOKINGS')
  ) {
    return {
      code: 'CONFLICT',
      message: 'This booking conflicts with existing fleet reservations or blocked dates on your calendar.'
    };
  }
  return {
    code: 'DATABASE_ERROR',
    message: 'Unable to update booking status. Please try again.'
  };
}

export async function acceptBookingAction(bookingId: string): Promise<BookingActionResult> {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { success: false, code: 'UNAUTHORIZED', message: 'Invalid session token.', error: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();

    // 1. Fetch booking details with listing ownership
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id, title, fleet_active_units)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      console.warn('[acceptBookingAction] Booking lookup failed:', { bookingId, fetchErr });
      return { success: false, code: 'NOT_FOUND', message: 'Booking not found', error: 'Booking not found' };
    }

    // 2. Ownership authorization check: only listing owner or admin can accept
    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (!listingObj || (listingObj.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN')) {
      console.warn('[acceptBookingAction] Forbidden action attempt:', { bookingId, callerId: claims.sub, ownerId: listingObj?.owner_id });
      return { success: false, code: 'FORBIDDEN', message: 'You are not authorized to accept this booking.', error: 'FORBIDDEN' };
    }

    const activeUnits = typeof listingObj.fleet_active_units === 'number' ? listingObj.fleet_active_units : 1;

    // Conflict Guard: Multi-unit capacity-aware pre-check (authoritative continuous-unit check also runs in transition_booking_status)
    const { data: conflicts } = await adminClient
      .from('bookings')
      .select('id, start_date, end_date, units_requested')
      .eq('listing_id', booking.listing_id)
      .neq('id', bookingId)
      .in('status', ['CONFIRMED', 'IN_USE', 'IN_PROGRESS', 'RETURNED'])
      .lt('start_date', booking.end_date)
      .gt('end_date', booking.start_date);

    const confirmedUnits = (conflicts || []).reduce(
      (sum: number, c: any) => sum + Math.max(1, Number(c?.units_requested ?? 1)),
      0
    );

    if (confirmedUnits >= activeUnits) {
      return {
        success: false,
        code: 'CONFLICT',
        message: 'This booking conflicts with already confirmed reservations across all active fleet units.',
        error: 'CONFLICT',
      };
    }

    // Conflict Guard (b): Manual blocked dates capacity
    const { data: manualBlocks } = await adminClient
      .from('blocked_dates')
      .select('id, start_date, end_date, units_blocked')
      .eq('listing_id', booking.listing_id)
      .neq('reason', 'BOOKING')
      .lte('start_date', booking.end_date)
      .gte('end_date', booking.start_date);

    const manualUnits = (manualBlocks || []).reduce(
      (sum: number, blk: any) => sum + Math.max(1, Number(blk?.units_blocked ?? 1)),
      0
    );

    if (confirmedUnits + manualUnits >= activeUnits) {
      return {
        success: false,
        code: 'CONFLICT',
        message: 'This booking conflicts with blocked fleet capacity on your calendar.',
        error: 'CONFLICT',
      };
    }

    console.info('[acceptBookingAction] Initiating status transition:', {
      bookingId,
      targetStatus: 'CONFIRMED',
      ownerId: claims.sub
    });

    const { data, error } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CONFIRMED'
    });

    if (error) {
      const classified = classifyBookingError(error);
      console.error('[acceptBookingAction] Stored procedure failed:', {
        bookingId,
        targetStatus: 'CONFIRMED',
        rawError: error,
        classified
      });
      return {
        success: false,
        code: classified.code,
        message: classified.message,
        error: classified.message
      };
    }

    // Insert notification for renter with canonical brand
    try {
      const listingTitle = listingObj?.title || 'rental vehicle';
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'GoRentls: Booking Request Approved',
          message: `Your booking request for "${listingTitle}" has been approved. Dates are reserved!`,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
    } catch (notifErr) {
      console.error('[acceptBookingAction] Failed to insert notification:', notifErr);
    }

    console.info('[acceptBookingAction] Booking accepted successfully', {
      bookingId,
      listingId: booking.listing_id,
      ownerId: claims.sub,
      renterId: booking.renter_id,
      newStatus: 'CONFIRMED',
      timestamp: new Date().toISOString()
    });

    revalidatePath('/dashboard/bookings');
    revalidatePath('/dashboard');
    revalidatePath('/owner/bookings');
    revalidatePath('/owner');
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return {
      success: true,
      bookingId: booking.id,
      status: 'CONFIRMED',
      reservedDates: [booking.start_date, booking.end_date],
      data
    };
  } catch (err) {
    console.error('[acceptBookingAction] Unexpected error:', err);
    return {
      success: false,
      code: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Failed to accept booking',
      error: err instanceof Error ? err.message : 'Failed to accept booking'
    };
  }
}

export async function rejectBookingAction(bookingId: string): Promise<BookingActionResult> {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { success: false, code: 'UNAUTHORIZED', message: 'Invalid session token.', error: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();

    // 1. Fetch booking details with listing ownership
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      console.warn('[rejectBookingAction] Booking lookup failed:', { bookingId, fetchErr });
      return { success: false, code: 'NOT_FOUND', message: 'Booking not found', error: 'Booking not found' };
    }

    // 2. Ownership authorization check: only listing owner or admin can reject
    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (!listingObj || (listingObj.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN')) {
      console.warn('[rejectBookingAction] Forbidden action attempt:', { bookingId, callerId: claims.sub, ownerId: listingObj?.owner_id });
      return { success: false, code: 'FORBIDDEN', message: 'You are not authorized to decline this booking.', error: 'FORBIDDEN' };
    }

    // Set cancellation_reason before transition to ensure proper audit reason
    await adminClient
      .from('bookings')
      .update({
        cancellation_reason: 'OWNER_REJECTED',
        updated_at: new Date().toISOString()
      })
      .eq('id', bookingId);

    console.info('[rejectBookingAction] Initiating status transition:', {
      bookingId,
      targetStatus: 'CANCELLED',
      ownerId: claims.sub
    });

    const { data, error } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CANCELLED'
    });

    if (error) {
      const classified = classifyBookingError(error);
      console.error('[rejectBookingAction] Stored procedure failed:', {
        bookingId,
        targetStatus: 'CANCELLED',
        rawError: error,
        classified
      });
      return {
        success: false,
        code: classified.code,
        message: classified.message,
        error: classified.message
      };
    }

    // Insert notification for renter with canonical brand
    try {
      const listingTitle = listingObj?.title || 'rental vehicle';
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'GoRentls: Booking Request Declined',
          message: `Your booking request for "${listingTitle}" was declined by the owner. ${((booking as any)?.payment_model || 'OWNER_COLLECTS') === 'OWNER_COLLECTS' || booking?.payment_status === 'UNPAID' ? 'No payment was charged.' : 'Full refund has been initiated.'}`,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
    } catch (notifErr) {
      console.error('[rejectBookingAction] Failed to insert notification:', notifErr);
    }

    console.info('[rejectBookingAction] Booking declined successfully', {
      bookingId,
      listingId: booking.listing_id,
      ownerId: claims.sub,
      renterId: booking.renter_id,
      newStatus: 'CANCELLED',
      reason: 'OWNER_REJECTED',
      timestamp: new Date().toISOString()
    });

    revalidatePath('/dashboard/bookings');
    revalidatePath('/dashboard');
    revalidatePath('/owner/bookings');
    revalidatePath('/owner');
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[rejectBookingAction] Unexpected error:', err);
    return {
      success: false,
      code: 'UNEXPECTED_ERROR',
      message: err instanceof Error ? err.message : 'Failed to reject booking',
      error: err instanceof Error ? err.message : 'Failed to reject booking'
    };
  }
}

export interface AllocateVehicleInput {
  bookingId: string;
  vehicleRegistrationNumber: string;
  allocatedBy?: string;
}

const TS_COMMERCIAL_PLATE_REGEX = /^TS\s?(?:0[1-9]|1[0-9]|2[0-9]|3[0-6])\s?[A-Z]{1,2}\s?[0-9]{4}$/i;

export async function allocateVehicleAction(input: AllocateVehicleInput): Promise<BookingActionResult> {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims?.sub) return { success: false, code: 'UNAUTHORIZED', error: 'UNAUTHORIZED' };

    const cleanPlate = input.vehicleRegistrationNumber.trim().toUpperCase().replace(/\s+/g, ' ');

    // Statutory Check: TS Commercial Plate Format (Motor Vehicles Act 1988)
    if (!TS_COMMERCIAL_PLATE_REGEX.test(cleanPlate)) {
      return {
        success: false,
        code: 'REGULATORY_REJECTION',
        error: 'INVALID_TELANGANA_REGISTRATION_FORMAT: Must follow TS RTA commercial registration format (e.g., TS 09 UB 1234)'
      };
    }

    const adminClient = getSupabaseAdminClient();
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id)')
      .eq('id', input.bookingId)
      .maybeSingle();

    if (fetchErr || !booking) return { success: false, code: 'NOT_FOUND', error: 'Booking not found' };

    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (listingObj?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { success: false, code: 'FORBIDDEN', error: 'Unauthorized to allocate vehicle for this booking' };
    }

    // Physical vehicle concurrency check on overlapping dates
    const { data: conflicts } = await adminClient
      .from('bookings')
      .select('id')
      .eq('vehicle_registration_number', cleanPlate)
      .neq('id', input.bookingId)
      .in('status', ['CONFIRMED', 'IN_USE', 'IN_PROGRESS'])
      .lte('start_date', booking.end_date)
      .gte('end_date', booking.start_date);

    if (conflicts && conflicts.length > 0) {
      return {
        success: false,
        code: 'CONFLICT',
        error: 'Specific vehicle asset is already allocated on overlapping dates'
      };
    }

    const allocatedAt = new Date().toISOString();
    const { data: updated, error: updateErr } = await adminClient
      .from('bookings')
      .update({
        vehicle_registration_number: cleanPlate,
        allocated_at: allocatedAt,
        updated_at: allocatedAt
      })
      .eq('id', input.bookingId)
      .select()
      .single();

    if (updateErr) {
      return { success: false, code: 'DATABASE_ERROR', error: updateErr.message };
    }

    return {
      success: true,
      bookingId: input.bookingId,
      vehicleRegistrationNumber: cleanPlate,
      plateType: 'COMMERCIAL_YELLOW_BLACK',
      allocatedAt,
      data: updated
    };
  } catch (err) {
    return { success: false, code: 'UNEXPECTED_ERROR', error: err instanceof Error ? err.message : 'Allocation failed' };
  }
}

export interface AcknowledgeCollectionInput {
  bookingId: string;
  paymentMode: 'UPI' | 'CASH' | 'CARD_AT_STORE';
  amountCollectedPaise: number;
  depositCollectedPaise: number;
  transactionReference?: string;
  ownerId?: string;
}

export async function acknowledgeCollectionAction(input: AcknowledgeCollectionInput): Promise<BookingActionResult> {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims?.sub) return { success: false, code: 'UNAUTHORIZED', error: 'UNAUTHORIZED' };

    if (!['UPI', 'CASH', 'CARD_AT_STORE'].includes(input.paymentMode)) {
      return { success: false, code: 'INVALID_PAYMENT_MODE', error: 'Unsupported offline payment mode' };
    }

    const adminClient = getSupabaseAdminClient();
    const { data: callerUser } = await adminClient
      .from('users')
      .select('id, user_type, is_active')
      .eq('id', claims.sub)
      .maybeSingle();

    if (!callerUser || callerUser.is_active === false) {
      return { success: false, code: 'UNAUTHORIZED', error: 'Caller account is inactive or not found' };
    }

    const callerRole = String(callerUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id)')
      .eq('id', input.bookingId)
      .maybeSingle();

    if (fetchErr || !booking) return { success: false, code: 'NOT_FOUND', error: 'Booking not found' };

    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (listingObj?.owner_id !== claims.sub && callerRole !== 'ADMIN' && callerRole !== 'SUPER_ADMIN') {
      return { success: false, code: 'FORBIDDEN', error: 'Caller is not the owner of this booking' };
    }

    if (booking.status !== 'CONFIRMED') {
      return { success: false, code: 'INVALID_STATUS', error: `Cannot acknowledge collection in status ${booking.status}` };
    }

    // Exact amount verification in paise
    const expectedRentalPaise = Math.round(Number(booking.rental_amount || 0) * 100);
    const expectedDepositPaise = Math.round(Number(booking.security_deposit || 0) * 100);

    if (input.amountCollectedPaise !== expectedRentalPaise) {
      return {
        success: false,
        code: 'AMOUNT_MISMATCH',
        error: `Collected rental amount (${input.amountCollectedPaise}) differs from contract price (${expectedRentalPaise})`
      };
    }

    if (input.depositCollectedPaise !== expectedDepositPaise) {
      return {
        success: false,
        code: 'DEPOSIT_MISMATCH',
        error: `Collected deposit amount (${input.depositCollectedPaise}) differs from required deposit (${expectedDepositPaise})`
      };
    }

    // Insert offline payment log into payments table
    try {
      await adminClient.from('payments').insert({
        booking_id: input.bookingId,
        amount: input.amountCollectedPaise / 100,
        payment_type: 'OFFLINE_STORE',
        payment_method: input.paymentMode,
        status: 'PAID',
        kind: 'STORE_COLLECTION',
        escrow_reference: input.transactionReference || 'OFFLINE_STORE_RECEIPT',
        created_at: new Date().toISOString()
      });
    } catch (payErr) {
      console.warn('[acknowledgeCollectionAction] payments insert non-fatal:', payErr);
    }

    // Update booking payment and deposit status
    const { data: updated, error: updateErr } = await adminClient
      .from('bookings')
      .update({
        payment_status: 'PAID',
        deposit_status: 'HELD_BY_OWNER',
        remaining_amount: 0,
        updated_at: new Date().toISOString()
      })
      .eq('id', input.bookingId)
      .select()
      .single();

    if (updateErr) {
      return { success: false, code: 'DATABASE_ERROR', error: updateErr.message };
    }

    return {
      success: true,
      bookingId: input.bookingId,
      paymentStatus: 'PAID',
      depositStatus: 'HELD_BY_OWNER',
      balanceDuePaise: 0,
      data: updated
    };
  } catch (err) {
    return { success: false, code: 'UNEXPECTED_ERROR', error: err instanceof Error ? err.message : 'Collection failed' };
  }
}

export async function ownerReturnBookingAction(bookingId: string) {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();

    // 1. Fetch booking with listing details
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    // 2. Verify caller is listing owner or admin
    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (listingObj?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to return this booking.' };
    }

    // 3. Verify status is active (IN_USE or IN_PROGRESS)
    if (!['IN_USE', 'IN_PROGRESS'].includes(booking.status)) {
      return { error: 'This booking is not currently active.' };
    }

    // 4. Insert return handover log
    try {
      await adminClient.from("handover_logs").insert({
        booking_id: booking.id,
        log_type: "RETURN",
        logged_by: claims.sub,
        item_condition: "RETURNED_TO_STORE",
        notes: "Vehicle returned to store counter by renter",
      });
    } catch (logErr) {
      console.warn('[ownerReturnBookingAction] Log insertion non-fatal:', logErr);
    }

    // 5. Canonical transition to RETURNED
    const { data, error } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'RETURNED'
    });

    if (error) {
      console.error('[ownerReturnBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to mark return' };
    }

    // 6. Notify renter
    try {
      const listingTitle = listingObj?.title || 'rental vehicle';
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'Vehicle Returned to Store',
          message: `Your return for "${listingTitle}" has been received by the owner and is pending condition verification.`,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
    } catch (notifErr) {
      console.error('[ownerReturnBookingAction] Failed to insert notification:', notifErr);
    }

    revalidatePath('/dashboard/bookings');
    revalidatePath('/dashboard');
    revalidatePath('/owner/bookings');
    revalidatePath('/owner');
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[ownerReturnBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to mark item as returned' };
  }
}

export async function completeBookingAction(bookingId: string) {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();

    // Fetch booking details to verify owner/admin authorization
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (listingObj?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to complete this booking.' };
    }

    // Must be in RETURNED state
    if (booking.status !== 'RETURNED') {
      return { error: 'Booking must be in RETURNED status before final verification and completion.' };
    }

    const { data, error } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'COMPLETED'
    });

    if (error) {
      console.error('[completeBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to complete booking' };
    }

    // Insert completion notification for renter
    try {
      const listingTitle = listingObj?.title || 'rental vehicle';
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'Rental Completed & Verified',
          message: `The owner has verified the return of "${listingTitle}". Thank you for renting with GoRentls!`,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
    } catch (notifErr) {
      console.error('[completeBookingAction] Failed to insert notification:', notifErr);
    }

    revalidatePath('/dashboard/bookings');
    revalidatePath('/dashboard');
    revalidatePath('/owner/bookings');
    revalidatePath('/owner');
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[completeBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to complete booking' };
  }
}

export async function cancelBookingAction(bookingId: string) {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // Fetch booking details to verify renter/owner/admin authorization
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(owner_id)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    if (booking.renter_id !== claims.sub && booking.listing?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to cancel this booking.' };
    }

    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CANCELLED'
    });

    if (error) {
      console.error('[cancelBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to cancel booking' };
    }

    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[cancelBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to cancel booking' };
  }
}

export interface HandoverBookingInput {
  bookingId: string;
  handoverOtp?: string;
  drivingLicenceVerified?: boolean;
  odometerKm?: number;
  fuelPercent?: number;
  photos?: { front: string; back: string; left: string; right: string };
  ownerId?: string;
}

export async function handoverBookingAction(bookingIdOrInput: string | HandoverBookingInput): Promise<BookingActionResult> {
  try {
    const input: HandoverBookingInput = typeof bookingIdOrInput === 'string'
      ? { bookingId: bookingIdOrInput }
      : bookingIdOrInput;
    const bookingId = input.bookingId;

    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { success: false, error: 'UNAUTHORIZED', message: 'UNAUTHORIZED', code: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();

    // 1. Fetch booking with listing details
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { success: false, error: 'Booking not found', message: 'Booking not found', code: 'NOT_FOUND' };
    }

    // 2. Verify caller is the listing owner or admin
    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    if (listingObj?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { success: false, error: 'You are not authorized for this booking.', message: 'You are not authorized for this booking.', code: 'FORBIDDEN' };
    }

    // 3. Verify status is CONFIRMED (allowed pre-handover state)
    if (booking.status !== 'CONFIRMED') {
      const errMsg = `Booking not eligible for handover in status ${booking.status}`;
      return { success: false, error: errMsg, message: errMsg, code: 'INVALID_STATUS' };
    }

    // 4. Precondition: Collection must be acknowledged first!
    if (booking.payment_status !== 'PAID') {
      const errMsg = 'Cannot handover vehicle before store collection payment is acknowledged';
      return {
        success: false,
        error: errMsg,
        message: errMsg,
        code: 'PAYMENT_PENDING'
      };
    }

    // 5. OTP Validation if provided
    if (input.handoverOtp) {
      if (booking.handover_otp && input.handoverOtp.trim() !== booking.handover_otp.trim()) {
        const errMsg = 'Handover OTP does not match renter voucher';
        return {
          success: false,
          error: errMsg,
          message: errMsg,
          code: 'INVALID_OTP'
        };
      }
    }

    // 6. Driving Licence Verification if provided
    if (input.drivingLicenceVerified === false) {
      const errMsg = 'Physical driving licence must be inspected and verified by owner';
      return {
        success: false,
        error: errMsg,
        message: errMsg,
        code: 'DL_NOT_VERIFIED'
      };
    }

    // 7. 4-corner baseline photos validation if photos provided
    if (input.photos) {
      if (!input.photos.front || !input.photos.back || !input.photos.left || !input.photos.right) {
        const errMsg = 'All 4 baseline corner photos (front, back, left, right) are required before handover';
        return {
          success: false,
          error: errMsg,
          message: errMsg,
          code: 'INCOMPLETE_PHOTOS'
        };
      }
    }

    // 8. Odometer & Fuel checks if provided
    if (input.odometerKm !== undefined && (typeof input.odometerKm !== 'number' || input.odometerKm <= 0)) {
      const errMsg = 'Odometer reading must be a positive integer';
      return { success: false, error: errMsg, message: errMsg, code: 'INVALID_ODOMETER' };
    }
    if (input.fuelPercent !== undefined && (typeof input.fuelPercent !== 'number' || input.fuelPercent < 0 || input.fuelPercent > 100)) {
      const errMsg = 'Fuel percentage must be between 0 and 100';
      return { success: false, error: errMsg, message: errMsg, code: 'INVALID_FUEL' };
    }

    // 9. Insert handover log if photos or odometer provided
    if (input.photos || input.odometerKm !== undefined) {
      try {
        await adminClient.from('handover_logs').insert({
          booking_id: bookingId,
          log_type: 'PICKUP',
          logged_by: claims.sub,
          odometer_reading: input.odometerKm,
          fuel_level: input.fuelPercent,
          evidence_images: input.photos ? [input.photos.front, input.photos.back, input.photos.left, input.photos.right] : [],
          created_at: new Date().toISOString()
        });
      } catch (logErr) {
        console.warn('[handoverBookingAction] Handover log insert non-fatal:', logErr);
      }
    }

    // 10. Call canonical database transition function
    const { data, error } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'IN_USE'
    });

    if (error) {
      console.error('[handoverBookingAction] Stored procedure failed:', error);
      const errMsg = error.message || 'Failed to mark handover';
      return { success: false, error: errMsg, message: errMsg, code: 'DATABASE_ERROR' };
    }

    // 11. Preserve held escrow_status (ADVANCE_HELD / FULL_HELD) — never overwrite to 'NOT_HELD'
    const preservedEscrowStatus = booking.escrow_status || 'ADVANCE_HELD';

    // 12. Insert notification for renter via admin client
    try {
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'Booking Handover Complete',
          message: `Your rental for "${listingObj?.title || 'vehicle'}" has started. Vehicle handed over!`,
          type: 'BOOKING',
          is_read: false,
          created_at: new Date().toISOString()
        });
    } catch (notifErr) {
      console.error('[handoverBookingAction] Failed to insert notification:', notifErr);
    }

    revalidatePath('/dashboard/bookings');
    revalidatePath('/dashboard');
    revalidatePath('/owner/bookings');
    revalidatePath('/owner');
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);

    return {
      success: true,
      bookingId,
      status: 'IN_USE',
      escrowStatus: preservedEscrowStatus,
      handoverTimestamp: new Date().toISOString(),
      data
    };
  } catch (err) {
    console.error('[handoverBookingAction] Unexpected error:', err);
    const errMsg = err instanceof Error ? err.message : 'Failed to mark handover';
    return { success: false, error: errMsg, message: errMsg, code: 'UNEXPECTED_ERROR' };
  }
}

export async function renterReturnBookingAction(request: {
  bookingId: string;
  condition: string;
  photos: string[];
  notes: string;
}) {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, renter_id')
      .eq('id', request.bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    if (booking.renter_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to return this item.' };
    }

    if (booking.status !== 'IN_USE') {
      return { error: 'This booking is not active.' };
    }

    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Insert handover log
    try {
      const { error: logError } = await supabaseAdmin.from("handover_logs").insert({
        booking_id: booking.id,
        log_type: "RETURN",
        logged_by: claims.sub,
        item_condition: request.condition,
        evidence_images: request.photos,
        notes: request.notes,
      });
      if (logError) console.warn('[renterReturnBookingAction] Handover log non-fatal:', logError);
    } catch (logErr) {
      console.warn('[renterReturnBookingAction] Handover log exception non-fatal:', logErr);
    }

    // 2. Transition booking status to RETURNED using caller session
    const { error: transitionError } = await supabase.rpc('transition_booking_status', {
      p_booking_id: booking.id,
      p_new_status: 'RETURNED'
    });

    if (transitionError) {
      console.error('[renterReturnBookingAction] RPC failed:', transitionError);
      return { error: transitionError.message || 'Failed to update booking status' };
    }

    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${booking.id}`);
    return { success: true };
  } catch (err) {
    console.error('[renterReturnBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to process return' };
  }
}

export interface ReturnBookingInput {
  bookingId: string;
  odometerKm?: number;
  fuelPercent?: number;
  photos?: { front: string; back: string; left: string; right: string };
  depositSettlement?: {
    depositDeductionPaise: number;
    deductionReason?: string;
    depositRefundedPaise: number;
    settledOffline: boolean;
    disputed?: boolean;
  };
  callerId?: string;
}

export async function completeReturnAction(input: ReturnBookingInput): Promise<BookingActionResult> {
  try {
    const { token, claims } = await resolveBookingsCaller();
    if (!claims?.sub) return { success: false, code: 'UNAUTHORIZED', error: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();
    const { data: callerUser } = await adminClient
      .from('users')
      .select('id, user_type, is_active')
      .eq('id', claims.sub)
      .maybeSingle();

    if (!callerUser || callerUser.is_active === false) {
      return { success: false, code: 'UNAUTHORIZED', error: 'Caller account is inactive or not found' };
    }

    const callerRole = String(callerUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id)')
      .eq('id', input.bookingId)
      .maybeSingle();

    if (fetchErr || !booking) return { success: false, code: 'NOT_FOUND', error: 'Booking not found' };

    const listingObj = Array.isArray(booking.listing) ? booking.listing[0] : booking.listing;
    const isOwner = listingObj?.owner_id === claims.sub;
    const isRenter = booking.renter_id === claims.sub;
    const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';

    if (!isOwner && !isRenter && !isAdmin) {
      return { success: false, code: 'FORBIDDEN', error: 'Unauthorized caller for vehicle return' };
    }

    if (!['IN_USE', 'RETURNED'].includes(booking.status)) {
      return { success: false, code: 'INVALID_STATUS', error: `Cannot return booking in status ${booking.status}` };
    }

    // 4-corner return photos validation
    if (input.photos) {
      if (!input.photos.front || !input.photos.back || !input.photos.left || !input.photos.right) {
        return {
          success: false,
          code: 'INCOMPLETE_PHOTOS',
          error: 'Return inspection requires all 4 corner condition photos'
        };
      }
    }

    // Odometer regression check
    if (input.odometerKm !== undefined) {
      const { data: pickupLogs } = await adminClient
        .from('handover_logs')
        .select('odometer_reading')
        .eq('booking_id', input.bookingId)
        .eq('log_type', 'PICKUP')
        .order('created_at', { ascending: false })
        .limit(1);

      const pickupOdo = pickupLogs && pickupLogs[0] ? pickupLogs[0].odometer_reading : null;
      if (pickupOdo !== null && typeof pickupOdo === 'number' && input.odometerKm < pickupOdo) {
        return {
          success: false,
          code: 'ODOMETER_REGRESSION',
          error: `Return odometer (${input.odometerKm}) cannot be less than handover reading (${pickupOdo})`
        };
      }
    }

    // Deposit settlement reconciliation
    const expectedDepositPaise = Math.round(Number(booking.security_deposit || 0) * 100);
    const {
      depositDeductionPaise = 0,
      deductionReason = 'NONE',
      depositRefundedPaise = 0,
      settledOffline = true,
      disputed = false
    } = input.depositSettlement || {};

    if (input.depositSettlement) {
      if (depositDeductionPaise + depositRefundedPaise !== expectedDepositPaise) {
        return {
          success: false,
          code: 'DEPOSIT_MATH_MISMATCH',
          error: `Sum of deduction (${depositDeductionPaise}) and refund (${depositRefundedPaise}) must equal initial deposit (${expectedDepositPaise})`
        };
      }
    }

    // Insert return handover log
    try {
      await adminClient.from('handover_logs').insert({
        booking_id: input.bookingId,
        log_type: 'RETURN',
        logged_by: claims.sub,
        odometer_reading: input.odometerKm,
        fuel_level: input.fuelPercent,
        evidence_images: input.photos ? [input.photos.front, input.photos.back, input.photos.left, input.photos.right] : [],
        notes: deductionReason !== 'NONE' ? `Deduction: ${deductionReason}` : undefined,
        created_at: new Date().toISOString()
      });
    } catch (logErr) {
      console.warn('[completeReturnAction] Return log insert non-fatal:', logErr);
    }

    // Call transition_booking_status to COMPLETED first to guarantee state validity
    const { data: updatedBooking, error: transitionErr } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: input.bookingId,
      p_new_status: 'COMPLETED'
    });

    if (transitionErr) {
      console.error('[completeReturnAction] transition_booking_status failed:', transitionErr);
      return { success: false, code: 'DATABASE_ERROR', error: transitionErr.message };
    }

    // Update deposit tracking columns on booking after successful status transition
    const depositStatus = depositDeductionPaise > 0
      ? (disputed ? 'DISPUTED' : 'DEDUCTED')
      : 'REFUNDED';

    await adminClient
      .from('bookings')
      .update({
        deposit_deducted_amount: depositDeductionPaise / 100,
        deposit_refunded_amount: depositRefundedPaise / 100,
        deposit_status: depositStatus,
        updated_at: new Date().toISOString()
      })
      .eq('id', input.bookingId);

    // Calendar unblocking guarantee: delete blocked_dates for this booking
    try {
      await adminClient
        .from('blocked_dates')
        .delete()
        .eq('booking_id', input.bookingId);
    } catch (unblockErr) {
      console.warn('[completeReturnAction] Calendar unblocking delete non-fatal:', unblockErr);
    }

    revalidatePath('/dashboard/bookings');
    revalidatePath('/dashboard');
    revalidatePath('/owner/bookings');
    revalidatePath('/owner');
    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${input.bookingId}`);

    const damageClaimStatus = depositDeductionPaise > 0
      ? (disputed ? 'DISPUTED_ESCALATED' : 'AGREED_DEDUCTED')
      : 'NONE';

    return {
      success: true,
      bookingId: input.bookingId,
      status: 'COMPLETED',
      unblockedDates: true,
      damageClaimStatus,
      data: updatedBooking
    };
  } catch (err) {
    return { success: false, code: 'UNEXPECTED_ERROR', error: err instanceof Error ? err.message : 'Return failed' };
  }
}

export interface OwnerBookingItem {
  id: string;
  listingId: string;
  listingTitle: string;
  listingImage: string | null;
  listingType: string;
  city: string;
  state: string;
  pricePerDay: number;
  renterId: string;
  renterName: string;
  renterEmail: string;
  renterPhone: string;
  renterVerified: boolean;
  startDate: string;
  endDate: string;
  totalDays: number;
  rentalAmount: number;
  securityDeposit: number;
  totalAmount: number;
  advanceAmount: number;
  remainingAmount: number;
  platformFee: number;
  status: string;
  bookingStatus: string;
  paymentStatus: string;
  escrowStatus: string;
  message?: string;
  razorpayOrderId?: string | null;
  razorpayPaymentId?: string | null;
  cancellationReason?: string | null;
  createdAt: string;
  updatedAt: string;
  hasConflict: boolean;
  conflictDetails?: string | null;
}

/**
 * Authoritative Server Action: Load all bookings for the authenticated owner's listings.
 * Enforces server-side identity -> owned store/listings -> bookings.
 * Renter details, KYC verification status, and calendar conflict flags are resolved server-side.
 */
export async function getOwnerBookingsAction(): Promise<{
  success?: boolean;
  data?: OwnerBookingItem[];
  error?: string;
}> {
  try {
    const { claims } = await resolveBookingsCaller();
    if (!claims || !claims.sub) {
      return { error: 'UNAUTHORIZED' };
    }

    const ownerId = claims.sub;
    const adminClient = getSupabaseAdminClient();

    // 1. Authoritative resolution: Find listings owned by this user
    const { data: ownerListings, error: listingsErr } = await adminClient
      .from('listings')
      .select('id, title, city, state, price_per_day, security_deposit, images, type, owner_id, fleet_active_units')
      .eq('owner_id', ownerId);

    if (listingsErr) {
      console.error('[getOwnerBookingsAction] Error loading owner listings:', listingsErr);
      return { error: 'Failed to load owner listings' };
    }

    if (!ownerListings || ownerListings.length === 0) {
      return { success: true, data: [] };
    }

    const listingIds = ownerListings.map((l) => l.id);
    const listingMap = new Map(ownerListings.map((l) => [l.id, l]));

    // 2. Query all bookings for these listings
    const { data: bookings, error: bookingsErr } = await adminClient
      .from('bookings')
      .select(`
        *,
        renter:users!bookings_renter_id_fkey (id, full_name, email, phone)
      `)
      .in('listing_id', listingIds)
      .order('created_at', { ascending: false });

    if (bookingsErr) {
      console.error('[getOwnerBookingsAction] Error loading bookings:', bookingsErr);
      return { error: 'Failed to load bookings' };
    }

    if (!bookings || bookings.length === 0) {
      return { success: true, data: [] };
    }

    // 3. Query blocked dates to detect conflict overlap
    const { data: blockedDates } = await adminClient
      .from('blocked_dates')
      .select('id, listing_id, start_date, end_date, reason, booking_id, units_blocked')
      .in('listing_id', listingIds);

    // 4. Query renter verification (KYC status)
    const renterIds = [...new Set(bookings.map((b) => b.renter_id).filter(Boolean))];
    const verifiedRenters = new Set<string>();

    if (renterIds.length > 0) {
      try {
        const { data: profiles } = await adminClient
          .from('user_profiles')
          .select('user_id, kyc_status')
          .in('user_id', renterIds);

        if (profiles) {
          profiles.forEach((p) => {
            if (p.kyc_status === 'APPROVED') {
              verifiedRenters.add(p.user_id);
            }
          });
        }
      } catch (err) {
        // Non-fatal: default to unverified
        console.warn('[getOwnerBookingsAction] Profile KYC check skipped:', err);
      }
    }

    // Helper: test if two closed date intervals [s1, e1] and [s2, e2] overlap
    const datesOverlap = (s1: string, e1: string, s2: string, e2: string) => {
      return s1 <= e2 && e1 >= s2;
    };

    // 5. Transform and attach conflict analysis
    const items: OwnerBookingItem[] = bookings.map((b: any) => {
      const listing = listingMap.get(b.listing_id);
      const rawImages = Array.isArray(listing?.images) ? listing.images : [];
      const primaryImage = rawImages.length > 0 ? resolveImageUrl(rawImages[0]) : null;

      const renterObj = Array.isArray(b.renter) ? b.renter[0] : b.renter;
      const renterName = renterObj?.full_name || 'Verified Renter';
      const renterEmail = renterObj?.email || '';
      const renterPhone = renterObj?.phone || '';
      const isRenterVerified = verifiedRenters.has(b.renter_id);

      // Check conflict overlap for pending requests
      let hasConflict = false;
      let conflictDetails: string | null = null;

      const isPending = isPendingReviewStatus(b.status) || isPendingReviewStatus(b.booking_status);

      if (isPending) {
        const activeFleetUnits =
          typeof listing?.fleet_active_units === 'number' ? listing.fleet_active_units : 1;

        const overlappingConfirmed = bookings.filter((other: any) => {
          if (other.id === b.id || other.listing_id !== b.listing_id) return false;
          const otherActive = isCanonicalActiveStatus(other.status) || isCanonicalActiveStatus(other.booking_status);
          if (!otherActive) return false;
          return datesOverlap(b.start_date, b.end_date, other.start_date, other.end_date);
        });
        const confirmedUnitsCount = overlappingConfirmed.reduce(
          (sum: number, o: any) => sum + Math.max(1, Number(o?.units_requested ?? 1)),
          0
        );

        const overlappingManualBlocks = (blockedDates || []).filter((blk: any) => {
          if (blk.listing_id !== b.listing_id || blk.booking_id === b.id || blk.reason === 'BOOKING') return false;
          return datesOverlap(b.start_date, b.end_date, blk.start_date, blk.end_date);
        });
        const blockedUnitsCount = overlappingManualBlocks.reduce(
          (sum: number, blk: any) => sum + Math.max(1, Number(blk?.units_blocked ?? 1)),
          0
        );

        const competingPending = bookings.filter((other: any) => {
          if (other.id === b.id || other.listing_id !== b.listing_id) return false;
          const otherPending = isPendingReviewStatus(other.status) || isPendingReviewStatus(other.booking_status);
          if (!otherPending) return false;
          return datesOverlap(b.start_date, b.end_date, other.start_date, other.end_date);
        });

        if (confirmedUnitsCount + blockedUnitsCount >= activeFleetUnits) {
          hasConflict = true;
          conflictDetails =
            confirmedUnitsCount > 0 && overlappingConfirmed[0]
              ? `All ${activeFleetUnits} unit(s) are occupied by confirmed reservations (${overlappingConfirmed[0].start_date} to ${overlappingConfirmed[0].end_date}).`
              : `All ${activeFleetUnits} unit(s) are blocked (${overlappingManualBlocks[0]?.start_date} to ${overlappingManualBlocks[0]?.end_date}).`;
        } else if (confirmedUnitsCount + blockedUnitsCount + competingPending.length >= activeFleetUnits && competingPending[0]) {
          hasConflict = true;
          conflictDetails = `Overlaps with another pending request (${competingPending[0].start_date} to ${competingPending[0].end_date}).`;
        }
      }

      return {
        id: String(b.id),
        listingId: String(b.listing_id),
        listingTitle: listing?.title || 'Rental Item',
        listingImage: primaryImage,
        listingType: listing?.type || 'General',
        city: listing?.city || '',
        state: listing?.state || '',
        pricePerDay: Number(listing?.price_per_day) || 0,
        renterId: String(b.renter_id || ''),
        renterName,
        renterEmail,
        renterPhone,
        renterVerified: isRenterVerified,
        startDate: b.start_date,
        endDate: b.end_date,
        totalDays: Number(b.total_days) || 1,
        rentalAmount: Number(b.rental_amount) || 0,
        securityDeposit: Number(b.security_deposit) || 0,
        totalAmount: Number(b.total_amount) || 0,
        advanceAmount: Number(b.advance_amount) || 0,
        remainingAmount: Number(b.remaining_amount) || 0,
        platformFee: Number(b.platform_fee) || 0,
        status: b.status,
        bookingStatus: b.booking_status || b.status,
        paymentStatus: b.payment_status || 'PENDING',
        escrowStatus: b.escrow_status || 'PENDING',
        message: b.message || '',
        razorpayOrderId: b.razorpay_order_id,
        razorpayPaymentId: b.razorpay_payment_id,
        cancellationReason: b.cancellation_reason,
        createdAt: b.created_at,
        updatedAt: b.updated_at,
        hasConflict,
        conflictDetails,
      };
    });

    return {
      success: true,
      data: items,
    };
  } catch (err: any) {
    console.error('[getOwnerBookingsAction] Unexpected error:', err);
    return { error: err.message || 'Failed to retrieve owner bookings' };
  }
}

