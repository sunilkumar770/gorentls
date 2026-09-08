import { createClient } from '@supabase/supabase-js';
import { getTodayIST } from '@/utils/dateIST';

function getSupabaseAdmin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

/**
 * Checks whether a listing has any upcoming, active, pending, or ongoing bookings.
 * 1. Tries authoritative DB RPC public.listing_has_future_bookings
 * 2. Falls back to explicit bookings query using canonical active status set and IST date pinning
 */
export async function checkListingHasFutureBookings(listingId: string): Promise<boolean> {
  const supabase = getSupabaseAdmin();

  try {
    const { data: rpcResult, error: rpcError } = await supabase.rpc('listing_has_future_bookings', {
      p_listing_id: listingId,
    });

    if (!rpcError && typeof rpcResult === 'boolean') {
      return rpcResult;
    }
  } catch (e) {
    console.warn('[checkListingHasFutureBookings] RPC fallback invoked:', e);
  }

  // Fallback direct query
  const todayStr = getTodayIST();
  const TERMINAL_STATUSES = ['CANCELLED', 'REJECTED', 'COMPLETED', 'EXPIRED'];
  const IN_FLIGHT_STATUSES = ['IN_USE', 'IN_PROGRESS', 'DISPUTED', 'RETURNED'];

  const { data: activeBookings, error: queryErr } = await supabase
    .from('bookings')
    .select('id, status, booking_status, end_date, created_at')
    .eq('listing_id', listingId);

  if (queryErr || !activeBookings) {
    console.error('[checkListingHasFutureBookings] Direct query failed:', queryErr);
    // Conservative fail-safe: if query fails, assume true to prevent accidental deletion
    return true;
  }

  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  for (const b of activeBookings) {
    const status = (b.status || '').toUpperCase();
    const bStatus = (b.booking_status || '').toUpperCase();

    // Ignore if fully cancelled/rejected/completed/expired
    const isTerminal = TERMINAL_STATUSES.includes(status) || TERMINAL_STATUSES.includes(bStatus);
    if (isTerminal) {
      continue;
    }

    // Ignore stale uncompleted checkout attempts (PENDING_PAYMENT > 1 hr old)
    const isStalePending = (status === 'PENDING_PAYMENT' || bStatus === 'PENDING_PAYMENT') &&
      b.created_at && b.created_at < oneHourAgo;
    if (isStalePending) {
      continue;
    }

    // Check if end_date is in the future/today
    if (b.end_date && b.end_date >= todayStr) {
      return true;
    }

    // Check if in-flight even if end_date has passed (dispute or unreturned item)
    if (IN_FLIGHT_STATUSES.includes(status) || IN_FLIGHT_STATUSES.includes(bStatus)) {
      return true;
    }
  }

  return false;
}
