'use server';

import { getCurrentUser } from '@/lib/auth';
import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { createClient } from '@supabase/supabase-js';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

function getSupabaseServerClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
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

export async function openDisputeAction(data: {
  bookingId: string;
  openedByRole: 'RENTER' | 'OWNER';
  reasonCode: string;
  description: string;
  evidenceUrls?: string[];
}) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  const supabaseAdmin = getSupabaseAdminClient();

  // 1. Fetch current booking and verify transition guard
  const { data: booking, error: bookingErr } = await supabaseAdmin
    .from('bookings')
    .select('id, escrow_status, renter_id')
    .eq('id', data.bookingId)
    .single();

  if (bookingErr || !booking) {
    throw new Error(`Booking not found: ${bookingErr?.message || 'invalid ID'}`);
  }

  // Confirm caller is the renter (user_id matches renter_id)
  if (booking.renter_id !== user.id) {
    throw new Error('Unauthorized: Only the renter of this booking can open a dispute');
  }

  // Only allow dispute if escrow_status is in: ['ADVANCE_HELD', 'FULL_HELD', 'SECURITY_HELD']
  const allowedStates = ['ADVANCE_HELD', 'FULL_HELD', 'SECURITY_HELD'];
  if (!allowedStates.includes(booking.escrow_status)) {
    throw new Error(`Cannot open a dispute: Escrow status must be ADVANCE_HELD, FULL_HELD, or SECURITY_HELD. Current status is ${booking.escrow_status}`);
  }

  // 2. Insert direct dispute record
  const { data: dispute, error: disputeErr } = await supabaseAdmin
    .from('disputes')
    .insert({
      booking_id: data.bookingId,
      opened_by: user.id,
      opened_by_role: data.openedByRole,
      reason_code: data.reasonCode,
      description: data.description,
      evidence_urls: data.evidenceUrls || [],
      status: 'OPEN',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    })
    .select()
    .single();

  if (disputeErr || !dispute) {
    console.error('Failed to open dispute row in database:', disputeErr);
    throw new Error(`Failed to record dispute: ${disputeErr?.message || 'Database error'}`);
  }

  // 3. Freeze Funds in bookings table
  const { error: bookingUpdateErr } = await supabaseAdmin
    .from('bookings')
    .update({
      escrow_status: 'ON_HOLD',
      updated_at: new Date().toISOString()
    })
    .eq('id', data.bookingId);

  if (bookingUpdateErr) {
    console.error('Failed to update booking escrow status to ON_HOLD:', bookingUpdateErr);
  }

  // 4. Log administrative audit log
  await supabaseAdmin
    .from('admin_audit_logs')
    .insert({
      admin_user_id: user.id,
      admin_email: user.email,
      action: 'OPEN_DISPUTE',
      entity_type: 'DISPUTE',
      entity_id: dispute.id,
      description: `Dispute opened by ${data.openedByRole}. Booking escrow placed ON_HOLD. Dispute ID: ${dispute.id}`,
      created_at: new Date().toISOString()
    });

  revalidatePath(`/my-bookings`);
  revalidatePath(`/owner/bookings`);
  revalidatePath(`/checkout/${data.bookingId}`);

  return mapDisputeToSnakeCase(dispute);
}

export async function getDisputesAction(bookingId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;
  if (!token) {
    throw new Error('No authentication token found');
  }

  // Fetch booking to verify caller is renter or owner
  const supabaseClient = getSupabaseServerClient(token);
  const { data: booking, error: bookingErr } = await supabaseClient
    .from('bookings')
    .select('id, renter_id, listings(owner_id)')
    .eq('id', bookingId)
    .single();

  if (bookingErr || !booking) {
    throw new Error(`Booking not found: ${bookingErr?.message || 'invalid ID'}`);
  }

  const listingsObj: any = booking.listings;
  const ownerId = Array.isArray(listingsObj) ? listingsObj[0]?.owner_id : listingsObj?.owner_id;

  if (booking.renter_id !== user.id && ownerId !== user.id) {
    throw new Error('Unauthorized: You are not authorized to view disputes for this booking');
  }

  const { data: disputes, error: disputesErr } = await supabaseClient
    .from('disputes')
    .select('*')
    .eq('booking_id', bookingId);

  if (disputesErr) {
    console.error('getDisputesAction failed:', disputesErr);
    throw new Error(`Failed to fetch disputes: ${disputesErr.message}`);
  }

  return (disputes || []).map(mapDisputeToSnakeCase);
}


