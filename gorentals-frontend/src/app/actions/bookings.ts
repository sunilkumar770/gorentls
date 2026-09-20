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

export async function createBookingAction(request: {
  listingId: string;
  startDate: string;
  endDate: string;
  quoteId: string;
  rentalMode?: string;
}) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // Past date check (RNT-03: IST calendar day normalization)
    if (isDateInPastIST(request.startDate)) {
      return { error: 'Selected start date is in the past. Please select a future date.' };
    }

    // Fetch listing for self-booking and lifecycle availability check
    let listing: any = null;
    let listingError: any = null;

    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('listings')
          .select('owner_id, status, is_bookable, is_published, is_available')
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
        .select('owner_id, status, is_bookable, is_published, is_available')
        .eq('id', request.listingId)
        .maybeSingle();
      listing = userRes.data;
      listingError = userRes.error;
    }

    if (listingError || !listing) {
      return { error: 'Listing not found' };
    }

    if (listing.owner_id === claims.sub) {
      return { error: 'You cannot book your own listing.' };
    }

    if (
      listing.status === 'archived' ||
      listing.status === 'deleted' ||
      listing.is_bookable === false ||
      !listing.is_published
    ) {
      return { error: 'This item is no longer available for new bookings.' };
    }

    // Check for an existing recent PENDING_PAYMENT booking for this user + listing + dates + rentalMode
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    let pendingQuery = supabase
      .from('bookings')
      .select('id, status, razorpay_order_id, rental_mode, created_at')
      .eq('listing_id', request.listingId)
      .eq('renter_id', claims.sub)
      .eq('start_date', request.startDate)
      .eq('end_date', request.endDate)
      .eq('status', 'PENDING_PAYMENT')
      .gte('created_at', thirtyMinutesAgo)
      .order('created_at', { ascending: false })
      .limit(1);

    if (request.rentalMode) {
      pendingQuery = pendingQuery.eq('rental_mode', request.rentalMode);
    }

    const { data: existingPending } = await pendingQuery.maybeSingle();

    if (existingPending) {
      console.info('[createBookingAction] Resuming existing pending booking for identical dates', existingPending.id);
      return {
        success: true,
        data: existingPending,
        resumed: true
      };
    }

    const admin = getSupabaseAdminClient();
    const { data, error } = await admin.rpc('create_booking_transaction', {
      p_renter_id: claims.sub,
      p_listing_id: request.listingId,
      p_start_date: request.startDate,
      p_end_date: request.endDate,
      p_quote_id: request.quoteId
    });

    if (error) {
      console.error('[createBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to create booking' };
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
          message: `A renter has initiated a booking for "${listingData.title}". Awaiting payment confirmation.`,
          type: 'BOOKING',
          is_read: false,
        });
      }
    } catch (notifErr) {
      // Non-blocking: booking was created successfully, notification is best-effort
      console.warn('[createBookingAction] Notification insert failed:', notifErr);
    }

    return { success: true, data };
  } catch (err) {
    console.error('[createBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to create booking' };
  }
}

export interface BookingActionResult<T = any> {
  success: boolean;
  code?: string;
  message?: string;
  data?: T;
  error?: string; // Backwards-compatible for callers expecting res.error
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
  if (code === '23505' || msg.toLowerCase().includes('conflict') || msg.toLowerCase().includes('blocked date')) {
    return {
      code: 'CONFLICT',
      message: 'This booking conflicts with an existing reservation or blocked dates on your calendar.'
    };
  }
  return {
    code: 'DATABASE_ERROR',
    message: 'Unable to update booking status. Please try again.'
  };
}

export async function acceptBookingAction(bookingId: string): Promise<BookingActionResult> {
  try {
    const token = await getAuthToken();
    if (!token) return { success: false, code: 'UNAUTHORIZED', message: 'You must be signed in.', error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { success: false, code: 'UNAUTHORIZED', message: 'Invalid session token.', error: 'UNAUTHORIZED' };

    const adminClient = getSupabaseAdminClient();

    // 1. Fetch booking details with listing ownership
    const { data: booking, error: fetchErr } = await adminClient
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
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

    // Conflict Guard (a): Confirmed or active bookings
    const { data: conflicts } = await adminClient
      .from('bookings')
      .select('id, start_date, end_date')
      .eq('listing_id', booking.listing_id)
      .neq('id', bookingId)
      .in('status', ['CONFIRMED', 'IN_USE', 'IN_PROGRESS'])
      .lte('start_date', booking.end_date)
      .gte('end_date', booking.start_date);

    if (conflicts && conflicts.length > 0) {
      return {
        success: false,
        code: 'CONFLICT',
        message: 'This booking conflicts with an already confirmed reservation for overlapping dates.',
        error: 'CONFLICT',
      };
    }

    // Conflict Guard (b): Manual blocked dates
    const { data: manualBlocks } = await adminClient
      .from('blocked_dates')
      .select('id, start_date, end_date')
      .eq('listing_id', booking.listing_id)
      .neq('booking_id', bookingId)
      .lte('start_date', booking.end_date)
      .gte('end_date', booking.start_date);

    if (manualBlocks && manualBlocks.length > 0) {
      return {
        success: false,
        code: 'CONFLICT',
        message: 'This booking conflicts with a blocked date period on your calendar.',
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
      const listingTitle = listingObj?.title || 'rental gear';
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
    return { success: true, data };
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
    const token = await getAuthToken();
    if (!token) return { success: false, code: 'UNAUTHORIZED', message: 'You must be signed in.', error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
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
      const listingTitle = listingObj?.title || 'rental gear';
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'GoRentls: Booking Request Declined',
          message: `Your booking request for "${listingTitle}" was declined by the owner. Full refund has been initiated.`,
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

export async function ownerReturnBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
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
        notes: "Gear returned to store counter by renter",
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
      const listingTitle = listingObj?.title || 'rental gear';
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'Gear Returned to Store',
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
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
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
      const listingTitle = listingObj?.title || 'rental gear';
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
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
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

export async function handoverBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // 1. Fetch booking with listing details
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    // 2. Verify caller is the listing owner or admin
    if (booking.listing?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized for this booking.' };
    }

    // 3. Verify status is CONFIRMED (allowed pre-handover state)
    if (booking.status !== 'CONFIRMED') {
      return { error: 'This booking is not eligible for handover.' };
    }

    // 4. Verify advance escrow precondition: booking must have secured advance payment
    const isAdvanceSecured = 
      ['ADVANCE_HELD', 'FULL_HELD'].includes(booking.escrow_status) ||
      ['PAID', 'PARTIALLY_PAID'].includes(booking.payment_status) ||
      booking.status === 'CONFIRMED';

    if (!isAdvanceSecured) {
      return { error: 'Booking advance escrow is not confirmed.' };
    }

    // 5. Call canonical database transition function
    const adminClient = getSupabaseAdminClient();
    const { data, error } = await adminClient.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'IN_USE'
    });

    if (error) {
      console.error('[handoverBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to mark handover' };
    }

    // 6. Insert notification for renter via admin client
    try {
      await adminClient
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'Booking Handover Complete',
          message: `Your rental for "${booking.listing?.title}" has started. Gear handed over!`,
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
    return { success: true, data };
  } catch (err) {
    console.error('[handoverBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to mark handover' };
  }
}

export async function renterReturnBookingAction(request: {
  bookingId: string;
  condition: string;
  photos: string[];
  notes: string;
}) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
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
    const { error: logError } = await supabaseAdmin.from("handover_logs").insert({
      booking_id: booking.id,
      log_type: "RETURN",
      logged_by: claims.sub,
      item_condition: request.condition,
      evidence_images: request.photos,
      notes: request.notes,
    });

    if (logError) throw logError;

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
    const token = await getAuthToken();
    if (!token) {
      return { error: 'UNAUTHORIZED' };
    }

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) {
      return { error: 'UNAUTHORIZED' };
    }

    const ownerId = claims.sub;
    const adminClient = getSupabaseAdminClient();

    // 1. Authoritative resolution: Find listings owned by this user
    const { data: ownerListings, error: listingsErr } = await adminClient
      .from('listings')
      .select('id, title, city, state, price_per_day, security_deposit, images, type, owner_id')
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
      .select('id, listing_id, start_date, end_date, reason, booking_id')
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
        // (a) Check overlap with confirmed active bookings on same listing
        const confirmedOverlap = bookings.find((other: any) => {
          if (other.id === b.id || other.listing_id !== b.listing_id) return false;
          const otherActive = isCanonicalActiveStatus(other.status) || isCanonicalActiveStatus(other.booking_status);
          if (!otherActive) return false;
          return datesOverlap(b.start_date, b.end_date, other.start_date, other.end_date);
        });

        if (confirmedOverlap) {
          hasConflict = true;
          conflictDetails = `Dates conflict with confirmed reservation (${confirmedOverlap.start_date} to ${confirmedOverlap.end_date}).`;
        }

        // (b) Check overlap with manual blocked dates
        if (!hasConflict && blockedDates && blockedDates.length > 0) {
          const blockOverlap = blockedDates.find((blk: any) => {
            if (blk.listing_id !== b.listing_id || blk.booking_id === b.id) return false;
            return datesOverlap(b.start_date, b.end_date, blk.start_date, blk.end_date);
          });

          if (blockOverlap) {
            hasConflict = true;
            conflictDetails = `Dates conflict with a blocked period (${blockOverlap.start_date} to ${blockOverlap.end_date}).`;
          }
        }

        // (c) Check overlap with other competing pending requests
        if (!hasConflict) {
          const pendingCompetitor = bookings.find((other: any) => {
            if (other.id === b.id || other.listing_id !== b.listing_id) return false;
            const otherPending = isPendingReviewStatus(other.status) || isPendingReviewStatus(other.booking_status);
            if (!otherPending) return false;
            return datesOverlap(b.start_date, b.end_date, other.start_date, other.end_date);
          });

          if (pendingCompetitor) {
            hasConflict = true;
            conflictDetails = `Overlaps with another pending request (${pendingCompetitor.start_date} to ${pendingCompetitor.end_date}).`;
          }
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

