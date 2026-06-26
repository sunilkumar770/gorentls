'use server';

import { getCurrentUser } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { getSupabaseServerClient } from '@/lib/supabase';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute escrow operations.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const supabaseClient = getSupabaseServerClient(token);
  const { data: booking, error: bookingErr } = await supabaseClient
    .from('bookings')
    .select('id, status, booking_status, escrow_status, advance_amount, remaining_amount, platform_fee, gst_amount, total_amount, tds_amount, tcs_amount, dispute_window_ends_at')
    .eq('id', bookingId)
    .single();

  if (bookingErr || !booking) {
    console.error('getEscrowSummary failed to fetch booking:', bookingErr);
    throw new Error(`Failed to retrieve escrow summary: ${bookingErr?.message || 'Booking not found'}`);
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
  return cookieStore.get('gorentals_token')?.value;
}

export async function openDisputeAction(data: {
  bookingId: string;
  openedByRole: 'RENTER' | 'OWNER';
  reasonCode: string;
  description: string;
  evidenceUrls?: string[];
}) {
  try {
    const token = await getAuthToken();
    if (!token) throw new Error('Unauthorized');

    const response = await fetch(`${apiBaseUrl}/disputes`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({
        bookingId: data.bookingId,
        openedByRole: data.openedByRole,
        reasonCode: data.reasonCode,
        description: data.description,
        evidenceUrls: data.evidenceUrls || []
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(errText || 'Failed to open dispute');
    }

    const dispute = await response.json();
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
    if (!token) return [];

    const response = await fetch(`${apiBaseUrl}/disputes/booking/${bookingId}`, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      }
    });

    if (!response.ok) {
      console.error('getDisputesAction failed:', await response.text());
      return [];
    }

    const disputes = await response.json();
    return (disputes || []).map(mapDisputeToSnakeCase);
  } catch (err) {
    console.error('getDisputesAction failed:', err);
    return [];
  }
}


