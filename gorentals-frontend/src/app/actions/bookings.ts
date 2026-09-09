'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { verifyAndParseToken } from '@/utils/jwt';
import { createClient } from '@supabase/supabase-js';
import { isDateInPastIST } from '@/lib/date-utils';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute booking operations.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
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

    // Check for an existing recent PENDING_PAYMENT booking for this user + listing + rentalMode
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    let pendingQuery = supabase
      .from('bookings')
      .select('id, status, razorpay_order_id, rental_mode, created_at')
      .eq('listing_id', request.listingId)
      .eq('renter_id', claims.sub)
      .eq('status', 'PENDING_PAYMENT')
      .gte('created_at', thirtyMinutesAgo)
      .order('created_at', { ascending: false })
      .limit(1);

    if (request.rentalMode) {
      pendingQuery = pendingQuery.eq('rental_mode', request.rentalMode);
    }

    const { data: existingPending } = await pendingQuery.maybeSingle();

    if (existingPending) {
      console.log('[createBookingAction] Resuming existing pending booking', existingPending.id);
      return {
        success: true,
        data: existingPending,
        resumed: true
      };
    }

    const { data, error } = await supabase.rpc('create_booking_transaction', {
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

export async function acceptBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // 1. Fetch booking details with listing ownership
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    // 2. Ownership authorization check: only listing owner or admin can accept
    if (booking.listing?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to accept this booking.' };
    }

    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CONFIRMED'
    });

    if (error) {
      console.error('[acceptBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to accept booking' };
    }

    // Insert notification using admin client
    if (booking) {
      try {
        const supabaseAdmin = getSupabaseAdminClient();
        await supabaseAdmin
          .from('notifications')
          .insert({
            user_id: booking.renter_id,
            title: 'Booking Request Approved',
            message: `Your booking request for "${booking.listing?.title}" has been approved.`,
            type: 'SYSTEM',
            is_read: false,
            created_at: new Date().toISOString()
          });
      } catch (notifErr) {
        console.error('[acceptBookingAction] Failed to insert notification:', notifErr);
      }
    }

    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[acceptBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to accept booking' };
  }
}

export async function rejectBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // 1. Fetch booking details with listing ownership
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(owner_id, title)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    // 2. Ownership authorization check: only listing owner or admin can reject
    if (booking.listing?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to decline this booking.' };
    }

    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CANCELLED'
    });

    if (error) {
      console.error('[rejectBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to reject booking' };
    }

    // Insert notification using admin client
    if (booking) {
      try {
        const supabaseAdmin = getSupabaseAdminClient();
        await supabaseAdmin
          .from('notifications')
          .insert({
            user_id: booking.renter_id,
            title: 'Booking Request Declined',
            message: `Your booking request for "${booking.listing?.title}" was declined.`,
            type: 'SYSTEM',
            is_read: false,
            created_at: new Date().toISOString()
          });
      } catch (notifErr) {
        console.error('[rejectBookingAction] Failed to insert notification:', notifErr);
      }
    }

    revalidatePath('/my-rentals');
    revalidatePath(`/checkout/${bookingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[rejectBookingAction] Unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to reject booking' };
  }
}

export async function completeBookingAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // Fetch booking details to verify owner/admin authorization
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(owner_id)')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return { error: 'Booking not found' };
    }

    if (booking.listing?.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to complete this booking.' };
    }

    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'COMPLETED'
    });

    if (error) {
      console.error('[completeBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to complete booking' };
    }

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

    // 4. Verify financial preconditions: all required renter payments must be completed/captured
    if (booking.payment_status !== 'PAID') {
      if (Number(booking.remaining_amount || 0) > 0) {
        return { error: 'Final payment is still pending.' };
      }
      if (Number(booking.security_deposit || 0) > 0) {
        return { error: 'Security deposit not yet captured.' };
      }
      return { error: 'Renter payments are not completed.' };
    }

    // 5. Call database transition function
    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'IN_USE'
    });

    if (error) {
      console.error('[handoverBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to mark handover' };
    }

    // 6. Insert notification for renter via admin client
    try {
      const supabaseAdmin = getSupabaseAdminClient();
      await supabaseAdmin
        .from('notifications')
        .insert({
          user_id: booking.renter_id,
          title: 'Booking Handover Complete',
          message: `Your rental for "${booking.listing?.title}" has started.`,
          type: 'SYSTEM',
          is_read: false,
          created_at: new Date().toISOString()
        });
    } catch (notifErr) {
      console.error('[handoverBookingAction] Failed to insert notification:', notifErr);
    }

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
