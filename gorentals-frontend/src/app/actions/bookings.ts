'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { parseToken } from '@/utils/jwt';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
}

export async function createBookingAction(request: {
  listingId: string;
  startDate: string;
  endDate: string;
  quoteId: string;
}) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = parseToken(token);
    if (!claims) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // Past date check
    const start = new Date(request.startDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startCopy = new Date(start);
    startCopy.setHours(0, 0, 0, 0);
    if (startCopy < today) {
      return { error: 'Selected start date is in the past. Please select a future date.' };
    }

    // Fetch listing for self-booking check
    const { data: listing, error: listingError } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', request.listingId)
      .maybeSingle();

    if (listingError || !listing) {
      return { error: 'Listing not found' };
    }

    if (listing.owner_id === claims.sub) {
      return { error: 'You cannot book your own listing.' };
    }

    // Check for an existing recent PENDING_PAYMENT booking for this user + listing
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000).toISOString();
    const { data: existingPending } = await supabase
      .from('bookings')
      .select('id, status, razorpay_order_id, created_at')
      .eq('listing_id', request.listingId)
      .eq('renter_id', claims.sub)
      .eq('status', 'PENDING_PAYMENT')
      .gte('created_at', thirtyMinutesAgo)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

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

    const claims = parseToken(token);
    if (!claims) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CONFIRMED',
      p_caller_id: claims.sub,
      p_caller_role: claims.role
    });

    if (error) {
      console.error('[acceptBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to accept booking' };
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

    const claims = parseToken(token);
    if (!claims) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CANCELLED',
      p_caller_id: claims.sub,
      p_caller_role: claims.role
    });

    if (error) {
      console.error('[rejectBookingAction] Stored procedure failed:', error);
      return { error: error.message || 'Failed to reject booking' };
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

    const claims = parseToken(token);
    if (!claims) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'COMPLETED',
      p_caller_id: claims.sub,
      p_caller_role: claims.role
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

    const claims = parseToken(token);
    if (!claims) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    const { data, error } = await supabase.rpc('transition_booking_status', {
      p_booking_id: bookingId,
      p_new_status: 'CANCELLED',
      p_caller_id: claims.sub,
      p_caller_role: claims.role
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
