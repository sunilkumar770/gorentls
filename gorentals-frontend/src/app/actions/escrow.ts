'use server';

import { getCurrentUser, resolveServerAuthSession } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

 
function mapDisputeToSnakeCase(dispute: any) {
  if (!dispute) return null;
  return {
    id: dispute.id,
    booking_id: dispute.booking_id || dispute.bookingId,
    opened_by: dispute.opened_by || dispute.openedBy,
    opened_by_role: dispute.opened_by_role || dispute.openedByRole,
    reason_code: dispute.reason_code || dispute.reasonCode,
    description: dispute.description,
    status: dispute.status,
    evidence_urls: dispute.evidence_urls || dispute.evidenceUrls || [],
    owner_payout_amt: dispute.owner_payout_amt || dispute.ownerPayoutAmt || null,
    renter_refund_amt: dispute.renter_refund_amt || dispute.renterRefundAmt || null,
    resolved_by: dispute.resolved_by || dispute.resolvedBy || null,
    resolution_notes: dispute.resolution_notes || dispute.resolutionNotes || null,
    created_at: dispute.created_at || dispute.createdAt,
    updated_at: dispute.updated_at || dispute.updatedAt,
  };
}

export async function getEscrowSummary(bookingId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const cookieStore = await cookies();
  let token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value || '';
  if (!token) {
    try {
      const ssrSession = await resolveServerAuthSession();
      if (ssrSession?.token) token = ssrSession.token;
    } catch {}
  }

  const supabaseClient = token ? getSupabaseServerClient(token) : getSupabaseAdminClient();
  const { data: booking, error: bookingErr } = await supabaseClient
    .from('bookings')
    .select('id, renter_id, status, booking_status, escrow_status, advance_amount, remaining_amount, platform_fee, gst_amount, total_amount, tds_amount, tcs_amount, dispute_window_ends_at, listing:listings(owner_id)')
    .eq('id', bookingId)
    .single();

  if (bookingErr || !booking) {
    console.error('getEscrowSummary failed to fetch booking:', bookingErr);
    throw new Error(`Failed to retrieve escrow summary: ${bookingErr?.message || 'Booking not found'}`);
  }

  if (!token) {
    const listingRel = Array.isArray((booking as any).listing) ? (booking as any).listing[0] : (booking as any).listing;
    const isParty =
      (booking as any).renter_id === user.id ||
      listingRel?.owner_id === user.id ||
      user.role === 'ADMIN' ||
      user.role === 'SUPER_ADMIN';
    if (!isParty) {
      throw new Error('Unauthorized');
    }
  }

  return {
    bookingId: booking.id,
    bookingStatus: booking.status || booking.booking_status || 'CONFIRMED',
    escrowStatus: booking.escrow_status,
    advanceAmount: Number(booking.advance_amount || 0),
    remainingAmount: Number(booking.remaining_amount || 0),
    platformFee: Number(booking.platform_fee || 0),
    gstAmount: Number(booking.gst_amount || 0),
    totalCollected: Number(booking.total_amount || 0),
    tdsAmount: Number(booking.tds_amount || 0),
    tcsAmount: Number(booking.tcs_amount || 0),
    disputeWindowEndsAt: booking.dispute_window_ends_at,
  };
}

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
}

async function resolveEscrowCaller(checkExpiry = false): Promise<{
  token: string;
  claims: { sub: string; email?: string; role?: string } | null;
}> {
  const token = await getAuthToken();
  if (token) {
    let parsed: Awaited<ReturnType<typeof verifyAndParseToken>> = null;
    try {
      parsed = await verifyAndParseToken(token);
    } catch {
      parsed = null;
    }
    if (!parsed || !parsed.sub || (checkExpiry && isTokenExpired(parsed))) {
      return { token, claims: null };
    }
    return { token, claims: parsed as any };
  }
  try {
    const ssrSession = await resolveServerAuthSession();
    if (ssrSession?.userId) {
      return {
        token: ssrSession.token || '',
        claims: {
          sub: ssrSession.userId,
          email: ssrSession.email,
          role: String(
            ssrSession.verifiedPayload?.user_type ||
              ssrSession.verifiedPayload?.role ||
              ''
          )
            .replace(/^ROLE_/, '')
            .toUpperCase(),
        },
      };
    }
  } catch {
    // ignore outside request context
  }
  return { token: '', claims: null };
}

export async function openDisputeAction(data: {
  bookingId: string;
  openedByRole: 'RENTER' | 'OWNER';
  reasonCode: string;
  description: string;
  evidenceUrls?: string[];
}) {
  try {
    const { token, claims } = await resolveEscrowCaller(false);
    if (!claims || !claims.sub) throw new Error('Unauthorized');

    const supabase = token ? getSupabaseServerClient(token) : getSupabaseAdminClient();

    // Verify caller is party to the booking
    const { data: booking, error: fetchErr } = await supabase
      .from('bookings')
      .select('*, listing:listings(owner_id)')
      .eq('id', data.bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      throw new Error('Booking not found');
    }

    const isRenter = booking.renter_id === claims.sub;
    const isOwner = booking.listing?.owner_id === claims.sub;
    const isAdmin = claims.role === 'ADMIN' || claims.role === 'SUPER_ADMIN';

    if (!isRenter && !isOwner && !isAdmin) {
      throw new Error('You are not authorized to open a dispute for this booking.');
    }
    
    // Insert dispute directly into Supabase
    const { data: dispute, error } = await supabase
      .from('disputes')
      .insert({
        booking_id: data.bookingId,
        opened_by: claims.sub,
        opened_by_role: data.openedByRole,
        reason_code: data.reasonCode,
        description: data.description,
        evidence_urls: data.evidenceUrls || [],
        status: 'OPEN'
      })
      .select()
      .single();

    if (error) {
      console.error('[openDisputeAction] failed:', error);
      throw new Error(error.message || 'Failed to open dispute');
    }

    revalidatePath(`/my-rentals`);
    revalidatePath(`/owner/bookings`);
    revalidatePath(`/checkout/${data.bookingId}`);

    return mapDisputeToSnakeCase(dispute);
  } catch (err) {
    console.error('openDisputeAction failed:', err);
    throw err;
  }
}

export async function getDisputesAction(bookingId: string) {
  try {
    const token = await getAuthToken();
    if (!token) throw new Error('Unauthorized');

    const supabase = getSupabaseServerClient(token);
    const { data: disputes, error } = await supabase
      .from('disputes')
      .select('*')
      .eq('booking_id', bookingId);

    if (error) {
      console.error('getDisputesAction failed:', error);
      throw new Error(error.message || 'Failed to fetch disputes');
    }

    return (disputes || []).map(mapDisputeToSnakeCase);
  } catch (err) {
    console.error('getDisputesAction failed:', err);
    throw err;
  }
}

/**
 * Resolves a dispute on a booking.
 * Strictly verifies admin credentials.
 * Fails closed with { error: ... } if dispute query fails or dispute is not found.
 */
export async function resolveDisputeAction(data: {
  disputeId: string;
  resolution: 'REFUND_RENTER' | 'PAYOUT_OWNER' | 'SPLIT' | 'RESOLVED';
  notes?: string;
  renterRefundAmt?: number;
  ownerPayoutAmt?: number;
}) {
  try {
    const { token, claims } = await resolveEscrowCaller(true);
    if (!claims || !claims.sub) {
      return { error: token ? 'Unauthorized: Invalid token' : 'Unauthorized: No token provided' };
    }

    const supabaseAdmin = getSupabaseAdminClient();
    const { data: dbUser, error: userErr } = await supabaseAdmin
      .from('users')
      .select('id, user_type, is_active')
      .eq('id', claims.sub)
      .maybeSingle();

    if (userErr || !dbUser) {
      if (claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
        return { error: 'Unauthorized: Only admins can resolve disputes' };
      }
      return { error: 'Unauthorized: Administrative verification failed' };
    }

    if (dbUser.is_active === false || dbUser.is_active === null) {
      return { error: 'Unauthorized: Account is deactivated' };
    }

    const verifiedRole = String(dbUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    if (verifiedRole !== 'ADMIN' && verifiedRole !== 'SUPER_ADMIN') {
      return { error: 'Unauthorized: Only admins can resolve disputes' };
    }

    const supabase = getSupabaseServerClient(token);

    // Fail-closed dispute lookup query
    const { data: dispute, error: disputeErr } = await supabase
      .from('disputes')
      .select('*, booking:bookings(*)')
      .eq('id', data.disputeId)
      .single();

    if (disputeErr || !dispute) {
      console.error('[resolveDisputeAction] Dispute lookup failed:', disputeErr);
      return { error: disputeErr?.message || 'Dispute not found' };
    }

    if (dispute.status === 'RESOLVED') {
      return { error: 'Dispute is already resolved' };
    }

    // Update dispute status
    const { data: updatedDispute, error: updateErr } = await supabase
      .from('disputes')
      .update({
        status: 'RESOLVED',
        resolved_by: claims.sub,
        resolution_notes: data.notes || ('Resolved via ' + data.resolution),
        renter_refund_amt: data.renterRefundAmt ?? null,
        owner_payout_amt: data.ownerPayoutAmt ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', data.disputeId)
      .select()
      .single();

    if (updateErr) {
      console.error('[resolveDisputeAction] Update failed:', updateErr);
      return { error: updateErr.message || 'Failed to update dispute' };
    }

    revalidatePath('/admin/disputes');
    if (dispute.booking_id) {
      revalidatePath('/checkout/' + dispute.booking_id);
    }

    return { success: true, dispute: mapDisputeToSnakeCase(updatedDispute) };
  } catch (err: any) {
    console.error('[resolveDisputeAction] Unexpected error:', err);
    return { error: err.message || 'Failed to resolve dispute' };
  }
}



