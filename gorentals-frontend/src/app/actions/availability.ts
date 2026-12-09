'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { CANONICAL_ACTIVE_BOOKING_STATUSES } from '@/constants/bookingStatus';
import { getTodayIST } from '@/utils/dateIST';
export interface BlockedRange {
  id: string;
  startDate: string;
  endDate: string;
  reason: 'BOOKING' | 'MANUAL' | 'PENDING_REQUEST';
  reasonLabel?: string;
}

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
}

function isValidUUID(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

const ACTIVE_BOOKING_STATUS_OR_FILTER = `status.in.(${CANONICAL_ACTIVE_BOOKING_STATUSES.join(',')}),booking_status.in.(${CANONICAL_ACTIVE_BOOKING_STATUSES.join(',')})`;

async function verifyActiveSession(): Promise<
  | { ok: true; userId: string; role: string; token: string }
  | { ok: false; error: AvailabilityErrorCode; message: string }
> {
  const token = await getAuthToken();
  if (!token) {
    return {
      ok: false,
      error: 'SESSION_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
    };
  }

  const claims = await verifyAndParseToken(token);
  if (!claims || !claims.sub || isTokenExpired(claims)) {
    return {
      ok: false,
      error: 'SESSION_EXPIRED',
      message: 'Your session has expired. Please sign in again.',
    };
  }

  let effectiveRole = String(claims.role || '').replace(/^ROLE_/, '').toUpperCase();

  try {
    const adminClient = getSupabaseAdminClient();
    const { data: dbUser, error: dbErr } = await adminClient
      .from('users')
      .select('id, user_type, is_active')
      .eq('id', claims.sub)
      .maybeSingle();

    if (dbErr) {
      return {
        ok: false,
        error: 'PERMISSION_DENIED',
        message: 'Unable to verify active account status.',
      };
    }

    if (!dbUser || dbUser.is_active === false) {
      return {
        ok: false,
        error: 'PERMISSION_DENIED',
        message: 'Your account is deactivated or unavailable.',
      };
    }

    if (dbUser.user_type) {
      effectiveRole = String(dbUser.user_type).replace(/^ROLE_/, '').toUpperCase();
    }
  } catch {
    // If admin client is unavailable in restricted local contexts without service role key, keep token check
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      return {
        ok: false,
        error: 'PERMISSION_DENIED',
        message: 'Unable to verify active account status.',
      };
    }
  }

  return {
    ok: true,
    userId: claims.sub,
    role: effectiveRole,
    token,
  };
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
): Promise<AvailabilityActionResponse<{ blockedRanges: BlockedRange[]; nextBookingDate?: string | null }>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    const session = await verifyActiveSession();
    if (!session.ok) {
      return {
        error: session.error,
        message: session.message,
      };
    }

    const supabase = getSupabaseServerClient(session.token);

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
      if (listing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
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
          if (adminListing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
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

    const todayStr = getTodayIST();

    // Query pending review bookings to show in amber on availability calendar
    let pendingRanges: BlockedRange[] = [];
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: pendingBookings } = await adminClient
          .from('bookings')
          .select('id, start_date, end_date, booking_status, status')
          .eq('listing_id', listingId)
          .or('status.in.(PENDING,PENDING_OWNER_REVIEW),booking_status.in.(PENDING,PENDING_OWNER_REVIEW)');

        if (pendingBookings && pendingBookings.length > 0) {
          const activePending = pendingBookings.filter((b: any) => !b.end_date || b.end_date >= todayStr);
          pendingRanges = activePending.map((b: any) => ({
            id: `pending-${b.id}`,
            startDate: String(b.start_date),
            endDate: String(b.end_date),
            reason: 'PENDING_REQUEST' as const,
            reasonLabel: 'Pending Review',
          }));
        }
      } catch (pendingErr) {
        console.warn('[getAvailabilityAction] Failed to load pending bookings:', pendingErr);
      }
    }

    // 2. Authoritative query: Try canonical RPC get_active_blocked_intervals first
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: rpcIntervals, error: rpcErr } = await adminClient.rpc('get_active_blocked_intervals', {
          p_listing_id: listingId,
        });

        if (!rpcErr && Array.isArray(rpcIntervals)) {
          const blockedRanges: BlockedRange[] = rpcIntervals.map((i: any) => ({
            id: String(i.id),
            startDate: String(i.start_date),
            endDate: String(i.end_date),
            reason: i.is_booking ? ('BOOKING' as const) : ('MANUAL' as const),
            reasonLabel: i.reason_label || undefined,
          }));

          const futureBookingDates: string[] = [];
          for (const i of rpcIntervals) {
            if (i.is_booking) {
              if (i.start_date >= todayStr) {
                futureBookingDates.push(i.start_date);
              } else if (i.end_date >= todayStr) {
                futureBookingDates.push(todayStr);
              }
            }
          }
          futureBookingDates.sort();
          const nextBookingDate = futureBookingDates.length > 0 ? futureBookingDates[0] : null;

          return {
            success: true,
            data: {
              blockedRanges: [...blockedRanges, ...pendingRanges],
              nextBookingDate,
            }
          };
        }
      } catch (rpcEx) {
        console.warn('[getAvailabilityAction] RPC fallback to direct tables:', rpcEx);
      }
    }

    // Fallback: Fetch manual blocked dates and active bookings in parallel
    const [blockedRes, bookingsRes] = await Promise.all([
      supabase
        .from('blocked_dates')
        .select('id, start_date, end_date, reason, booking_id')
        .eq('listing_id', listingId),
      supabase
        .from('bookings')
        .select('id, start_date, end_date, booking_status, status')
        .eq('listing_id', listingId)
        .or(ACTIVE_BOOKING_STATUS_OR_FILTER)
    ]);

    let blocks = blockedRes.data;
    let bookings = bookingsRes.data;

    // Retry with adminClient if user token was blocked by PostgREST RLS
    if (blockedRes.error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminBlocks = await adminClient
          .from('blocked_dates')
          .select('id, start_date, end_date, reason, booking_id')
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
          .select('id, start_date, end_date, booking_status, status')
          .eq('listing_id', listingId)
          .or(ACTIVE_BOOKING_STATUS_OR_FILTER);
        bookings = adminBookings.data;
      } catch {
        // ignore
      }
    }

    // Canonical active filter: only include intervals intersecting today or the future (end_date >= todayStr)
    const activeBlocks = (blocks || []).filter(b => !b.end_date || b.end_date >= todayStr);
    const activeBookings = (bookings || []).filter(b => !b.end_date || b.end_date >= todayStr);

    const blockedList: BlockedRange[] = activeBlocks.map(b => {
      const isBooking = b.reason === 'BOOKING';
      const range: BlockedRange = {
        id: b.id,
        startDate: b.start_date,
        endDate: b.end_date,
        reason: isBooking ? 'BOOKING' : 'MANUAL',
      };
      if (b.reason && b.reason !== 'MANUAL' && b.reason !== 'BOOKING') {
        range.reasonLabel = b.reason;
      }
      return range;
    });

    const dedupedBookingsList: BlockedRange[] = activeBookings
      .filter(bkg => {
        const isAlreadyBlocked = activeBlocks.some(b => {
          const matchesBookingId = Boolean(
            b.booking_id && (b.booking_id === bkg.id || b.booking_id === `booking-${bkg.id}` || `booking-${b.booking_id}` === bkg.id)
          );
          const matchesBookingDates = b.reason === 'BOOKING' && b.start_date === bkg.start_date && b.end_date === bkg.end_date;
          return matchesBookingId || matchesBookingDates;
        });
        return !isAlreadyBlocked;
      })
      .map(b => ({
        id: `booking-${b.id}`,
        startDate: b.start_date,
        endDate: b.end_date,
        reason: 'BOOKING' as const
      }));

    const blockedRanges: BlockedRange[] = [
      ...blockedList,
      ...dedupedBookingsList,
      ...pendingRanges
    ];

    // Compute nextBookingDate (earliest upcoming confirmed booking date)
    const futureBookingDates: string[] = [];
    for (const b of (bookings || [])) {
      if (b.start_date >= todayStr) {
        futureBookingDates.push(b.start_date);
      } else if (b.end_date >= todayStr) {
        futureBookingDates.push(todayStr);
      }
    }
    for (const b of (blocks || [])) {
      if (b.reason === 'BOOKING') {
        if (b.start_date >= todayStr) {
          futureBookingDates.push(b.start_date);
        } else if (b.end_date >= todayStr) {
          futureBookingDates.push(todayStr);
        }
      }
    }
    futureBookingDates.sort();
    const nextBookingDate = futureBookingDates.length > 0 ? futureBookingDates[0] : null;

    return { 
      success: true, 
      data: { 
        blockedRanges,
        nextBookingDate
      } 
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
  endDate: string,
  reason?: string,
  note?: string
): Promise<AvailabilityActionResponse<any>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    // 1. Authentication (must run before payload/date validation)
    const session = await verifyActiveSession();
    if (!session.ok) {
      return {
        error: session.error,
        message: session.message,
      };
    }

    const supabase = getSupabaseServerClient(session.token);

    // 2. Authorization: Verify caller owns listing
    let isAuthorized = false;
    let listingFound = false;

    const { data: listing } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      if (listing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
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
          if (adminListing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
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

    // 3. Date Range & Payload Validation
    if (!startDate || !endDate) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Please select both start and end dates.' 
      };
    }
    if (!isValidCalendarDate(startDate) || !isValidCalendarDate(endDate)) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Invalid date format provided.' 
      };
    }
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    if (endDate < startDate) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'End date cannot be earlier than start date.' 
      };
    }
    const todayStr = getTodayIST();
    if (endDate < todayStr) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Cannot block dates entirely in the past.' 
      };
    }
    if (startDate < todayStr) {
      return {
        error: 'INVALID_DATE_RANGE',
        message: 'Start date cannot be in the past.',
      };
    }
    const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays > 365) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Date range cannot exceed 365 days.' 
      };
    }

    // 4. Overlap Check: Prevent conflicts with active confirmed bookings (fail closed on DB error)
    const { data: conflictingBookings, error: bookingsCheckErr } = await supabase
      .from('bookings')
      .select('id')
      .eq('listing_id', listingId)
      .or(ACTIVE_BOOKING_STATUS_OR_FILTER)
      .lte('start_date', endDate)
      .gte('end_date', startDate)
      .limit(1);

    if (bookingsCheckErr) {
      console.error('[blockDatesAction] bookings conflict check failed:', bookingsCheckErr);
      return {
        error: 'AVAILABILITY_UPDATE_FAILED',
        message: 'Unable to verify existing bookings. Retry available.',
      };
    }

    if (conflictingBookings && conflictingBookings.length > 0) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range conflicts with an existing confirmed booking.' 
      };
    }

    // 5. Pre-insert conflict check: Prevent overlaps with existing blocked periods (fail closed on DB error)
    const { data: conflictingBlocks, error: blockCheckErr } = await supabase
      .from('blocked_dates')
      .select('id')
      .eq('listing_id', listingId)
      .lte('start_date', endDate)
      .gte('end_date', startDate)
      .limit(1);

    if (blockCheckErr) {
      console.error('[blockDatesAction] blocked_dates conflict check failed:', blockCheckErr);
      return {
        error: 'AVAILABILITY_UPDATE_FAILED',
        message: 'Unable to verify blocked periods. Retry available.',
      };
    }

    if (conflictingBlocks && conflictingBlocks.length > 0) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range overlaps with an existing blocked period.' 
      };
    }

    // 6. Safely encode reason & note into reason VARCHAR(50)
    const sanitizedReason = (note?.trim() ? `Custom: ${note.trim()}` : reason || 'MANUAL').slice(0, 50);

    const insertPayload = {
      listing_id: listingId,
      start_date: startDate,
      end_date: endDate,
      reason: sanitizedReason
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
      const isExclusionViolation = 
        insertError.code === '23P01' ||
        String(insertError.message || '').includes('23P01') ||
        String(insertError.message || '').includes('exclude_overlapping_dates') ||
        String(insertError.details || '').includes('exclude_overlapping_dates') ||
        String(insertError.hint || '').includes('exclude_overlapping_dates');

      if (isExclusionViolation) {
        return { 
          error: 'INVALID_DATE_RANGE', 
          message: 'Selected date range overlaps with an existing blocked period.' 
        };
      }

      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('blocked_dates')
          .insert(insertPayload)
          .select()
          .maybeSingle();
        insertedData = adminRes.data;
        insertError = adminRes.error;
      } catch (adminErr: any) {
        const isExclusionInAdmin = 
          adminErr?.code === '23P01' ||
          String(adminErr?.message || '').includes('23P01') ||
          String(adminErr?.message || '').includes('exclude_overlapping_dates') ||
          String(adminErr?.details || '').includes('exclude_overlapping_dates');

        if (isExclusionInAdmin) {
          return { 
            error: 'INVALID_DATE_RANGE', 
            message: 'Selected date range overlaps with an existing blocked period.' 
          };
        }
      }
    }

    if (insertError) {
      const isExclusionViolation = 
        insertError.code === '23P01' ||
        String(insertError.message || '').includes('23P01') ||
        String(insertError.message || '').includes('exclude_overlapping_dates') ||
        String(insertError.details || '').includes('exclude_overlapping_dates') ||
        String(insertError.hint || '').includes('exclude_overlapping_dates');

      if (isExclusionViolation) {
        return { 
          error: 'INVALID_DATE_RANGE', 
          message: 'Selected date range overlaps with an existing blocked period.' 
        };
      }

      console.error('[blockDatesAction] insert failed:', insertError);
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Unable to block selected dates. Retry available.' 
      };
    }

    revalidatePath(`/listings/${listingId}`);
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
    revalidatePath('/owner/listings');
    return { success: true, data: insertedData };
  } catch (err: any) {
    const isExclusionViolation = 
      err?.code === '23P01' ||
      String(err?.message || '').includes('23P01') ||
      String(err?.message || '').includes('exclude_overlapping_dates') ||
      String(err?.details || '').includes('exclude_overlapping_dates');

    if (isExclusionViolation) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range overlaps with an existing blocked period.' 
      };
    }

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
    if (blockId.startsWith('booking-') || blockId.startsWith('pending-')) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'Cannot manually unblock dates reserved by an active customer booking.' 
      };
    }

    if (!isValidUUID(blockId)) {
      return {
        error: 'AVAILABILITY_UPDATE_FAILED',
        message: 'Invalid block identifier provided.',
      };
    }

    const session = await verifyActiveSession();
    if (!session.ok) {
      return {
        error: session.error,
        message: session.message,
      };
    }

    const supabase = getSupabaseServerClient(session.token);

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
      if (listing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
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
          if (adminListing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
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

    // 3. Delete the blocked date record (never delete BOOKING rows)
    let deleteError: any = null;
    const res = await supabase
      .from('blocked_dates')
      .delete()
      .eq('id', blockId)
      .eq('listing_id', listingId)
      .neq('reason', 'BOOKING');

    deleteError = res.error;

    if (deleteError && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('blocked_dates')
          .delete()
          .eq('id', blockId)
          .eq('listing_id', listingId)
          .neq('reason', 'BOOKING');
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
    revalidatePath('/owner/listings');
    return { success: true };
  } catch (err: any) {
    console.error('[unblockDatesAction] unexpected error:', err);
    return { 
      error: 'AVAILABILITY_UPDATE_FAILED', 
      message: 'Unable to unblock dates. Retry available.' 
    };
  }
}

