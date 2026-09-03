'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { createClient } from '@supabase/supabase-js';
import { BlockedRange } from '@/types';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
}

function isValidUUID(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

export type AvailabilityErrorCode =
  | 'SESSION_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'LISTING_NOT_FOUND'
  | 'INVALID_DATE_RANGE'
  | 'AVAILABILITY_LOAD_FAILED'
  | 'AVAILABILITY_UPDATE_FAILED';

export interface AvailabilityActionResponse<T = any> {
  success?: boolean;
  data?: T;
  error?: AvailabilityErrorCode;
  message?: string;
}

/**
 * Authoritative Server Action: Load availability and blocked dates for a listing.
 * Verifies listing ownership on the server before querying blocked dates and active bookings.
 */
export async function getAvailabilityAction(
  listingId: string
): Promise<AvailabilityActionResponse<{ blockedRanges: BlockedRange[] }>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    const token = await getAuthToken();
    if (!token) {
      return { 
        error: 'SESSION_EXPIRED', 
        message: 'Your session has expired. Please sign in again.' 
      };
    }

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return { 
        error: 'SESSION_EXPIRED', 
        message: 'Your session has expired. Please sign in again.' 
      };
    }

    const supabase = getSupabaseServerClient(token);

    // 1. Authorize: Verify listing exists and user owns it or is ADMIN
    let isAuthorized = false;
    let listingFound = false;

    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      if (listing.owner_id === claims.sub || claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN') {
        isAuthorized = true;
      }
    } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      // Fallback with admin client if user-scoped query was restricted
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: adminListing } = await adminClient
          .from('listings')
          .select('owner_id')
          .eq('id', listingId)
          .maybeSingle();

        if (adminListing) {
          listingFound = true;
          if (adminListing.owner_id === claims.sub || claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN') {
            isAuthorized = true;
          }
        }
      } catch {
        // Fallback failed
      }
    }

    if (!listingFound) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    if (!isAuthorized) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'You are not authorized to view availability for this listing.' 
      };
    }

    // 2. Fetch manual blocked dates and active bookings in parallel
    const [blockedRes, bookingsRes] = await Promise.all([
      supabase
        .from('blocked_dates')
        .select('id, start_date, end_date, reason')
        .eq('listing_id', listingId),
      supabase
        .from('bookings')
        .select('id, start_date, end_date, booking_status')
        .eq('listing_id', listingId)
        .in('booking_status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'DISPUTED'])
    ]);

    let blocks = blockedRes.data;
    let bookings = bookingsRes.data;

    // Retry with adminClient if user token was blocked by PostgREST RLS
    if (blockedRes.error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminBlocks = await adminClient
          .from('blocked_dates')
          .select('id, start_date, end_date, reason')
          .eq('listing_id', listingId);
        blocks = adminBlocks.data;
      } catch {
        // ignore
      }
    }

    if (bookingsRes.error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminBookings = await adminClient
          .from('bookings')
          .select('id, start_date, end_date, booking_status')
          .eq('listing_id', listingId)
          .in('booking_status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'DISPUTED']);
        bookings = adminBookings.data;
      } catch {
        // ignore
      }
    }

    const blockedRanges: BlockedRange[] = [
      ...(blocks || []).map(b => ({
        id: b.id,
        startDate: b.start_date,
        endDate: b.end_date,
        reason: (b.reason === 'BOOKING' ? 'BOOKING' : 'MANUAL') as 'BOOKING' | 'MANUAL'
      })),
      ...(bookings || []).map(b => ({
        id: `booking-${b.id}`,
        startDate: b.start_date,
        endDate: b.end_date,
        reason: 'BOOKING' as const
      }))
    ];

    return { 
      success: true, 
      data: { blockedRanges } 
    };
  } catch (err: any) {
    console.error('[getAvailabilityAction] unexpected failure:', err);
    return { 
      error: 'AVAILABILITY_LOAD_FAILED', 
      message: 'Unable to load availability schedule. Retry available.' 
    };
  }
}

/**
 * Authoritative Server Action: Block date ranges manually on a listing.
 */
export async function blockDatesAction(
  listingId: string,
  startDate: string,
  endDate: string
): Promise<AvailabilityActionResponse<any>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    // 1. Date Range & Payload Validation
    if (!startDate || !endDate) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Please select both start and end dates.' 
      };
    }
    const start = new Date(startDate);
    const end = new Date(endDate);
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Invalid date format provided.' 
      };
    }
    if (endDate < startDate) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'End date cannot be earlier than start date.' 
      };
    }
    const todayStr = new Date().toISOString().split('T')[0];
    if (endDate < todayStr) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Cannot block dates entirely in the past.' 
      };
    }
    const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays > 365) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Date range cannot exceed 365 days.' 
      };
    }

    // 2. Authentication
    const token = await getAuthToken();
    if (!token) {
      return { 
        error: 'SESSION_EXPIRED', 
        message: 'Your session has expired. Please sign in again.' 
      };
    }

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return { 
        error: 'SESSION_EXPIRED', 
        message: 'Your session has expired. Please sign in again.' 
      };
    }

    const supabase = getSupabaseServerClient(token);

    // 3. Authorization: Verify caller owns listing
    let isAuthorized = false;
    let listingFound = false;

    const { data: listing } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      if (listing.owner_id === claims.sub || claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN') {
        isAuthorized = true;
      }
    } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: adminListing } = await adminClient
          .from('listings')
          .select('owner_id')
          .eq('id', listingId)
          .maybeSingle();
        if (adminListing) {
          listingFound = true;
          if (adminListing.owner_id === claims.sub || claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN') {
            isAuthorized = true;
          }
        }
      } catch {
        // ignore
      }
    }

    if (!listingFound) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    if (!isAuthorized) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'You are not authorized to block dates on this listing.' 
      };
    }

    // 4. Overlap Check: Prevent conflicts with active confirmed bookings
    const { data: conflictingBookings } = await supabase
      .from('bookings')
      .select('id')
      .eq('listing_id', listingId)
      .in('booking_status', ['CONFIRMED', 'IN_PROGRESS', 'IN_USE', 'DISPUTED'])
      .lte('start_date', endDate)
      .gte('end_date', startDate)
      .limit(1);

    if (conflictingBookings && conflictingBookings.length > 0) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range conflicts with an existing confirmed booking.' 
      };
    }

    // 5. Insert blocked date record
    const insertPayload = {
      listing_id: listingId,
      start_date: startDate,
      end_date: endDate,
      reason: 'MANUAL'
    };

    let insertedData: any = null;
    let insertError: any = null;

    const res = await supabase
      .from('blocked_dates')
      .insert(insertPayload)
      .select()
      .maybeSingle();

    insertedData = res.data;
    insertError = res.error;

    if (insertError && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('blocked_dates')
          .insert(insertPayload)
          .select()
          .maybeSingle();
        insertedData = adminRes.data;
        insertError = adminRes.error;
      } catch {
        // ignore
      }
    }

    if (insertError) {
      console.error('[blockDatesAction] insert failed:', insertError);
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Unable to block selected dates. Retry available.' 
      };
    }

    revalidatePath(`/listings/${listingId}`);
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
    return { success: true, data: insertedData };
  } catch (err: any) {
    console.error('[blockDatesAction] unexpected error:', err);
    return { 
      error: 'AVAILABILITY_UPDATE_FAILED', 
      message: 'Unable to block selected dates. Retry available.' 
    };
  }
}

/**
 * Authoritative Server Action: Unblock a manually blocked date range on a listing.
 */
export async function unblockDatesAction(
  listingId: string, 
  blockId: string
): Promise<AvailabilityActionResponse<any>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }
    if (!blockId) {
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Invalid block identifier provided.' 
      };
    }
    if (blockId.startsWith('booking-')) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'Cannot manually unblock dates reserved by an active customer booking.' 
      };
    }

    const token = await getAuthToken();
    if (!token) {
      return { 
        error: 'SESSION_EXPIRED', 
        message: 'Your session has expired. Please sign in again.' 
      };
    }

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return { 
        error: 'SESSION_EXPIRED', 
        message: 'Your session has expired. Please sign in again.' 
      };
    }

    const supabase = getSupabaseServerClient(token);

    // 1. Authorize: Verify caller owns listing
    let isAuthorized = false;
    let listingFound = false;

    const { data: listing } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      if (listing.owner_id === claims.sub || claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN') {
        isAuthorized = true;
      }
    } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: adminListing } = await adminClient
          .from('listings')
          .select('owner_id')
          .eq('id', listingId)
          .maybeSingle();
        if (adminListing) {
          listingFound = true;
          if (adminListing.owner_id === claims.sub || claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN') {
            isAuthorized = true;
          }
        }
      } catch {
        // ignore
      }
    }

    if (!listingFound) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    if (!isAuthorized) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'You are not authorized to unblock dates on this listing.' 
      };
    }

    // 2. Verify the block exists and is not booking-linked
    const { data: block } = await supabase
      .from('blocked_dates')
      .select('id, reason')
      .eq('id', blockId)
      .eq('listing_id', listingId)
      .maybeSingle();

    if (block?.reason === 'BOOKING') {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'Cannot manually unblock dates reserved by an active customer booking.' 
      };
    }

    // 3. Delete the blocked date record
    let deleteError: any = null;
    const res = await supabase
      .from('blocked_dates')
      .delete()
      .eq('id', blockId)
      .eq('listing_id', listingId);

    deleteError = res.error;

    if (deleteError && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('blocked_dates')
          .delete()
          .eq('id', blockId)
          .eq('listing_id', listingId);
        deleteError = adminRes.error;
      } catch {
        // ignore
      }
    }

    if (deleteError) {
      console.error('[unblockDatesAction] delete failed:', deleteError);
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Unable to unblock dates. Retry available.' 
      };
    }

    revalidatePath(`/listings/${listingId}`);
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
    return { success: true };
  } catch (err: any) {
    console.error('[unblockDatesAction] unexpected error:', err);
    return { 
      error: 'AVAILABILITY_UPDATE_FAILED', 
      message: 'Unable to unblock dates. Retry available.' 
    };
  }
}

