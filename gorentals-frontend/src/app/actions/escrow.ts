'use server';

import { getCurrentUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

export async function getEscrowSummary(bookingId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const supabase = getSupabaseAdminClient();

  // Fetch the booking details
  const { data: booking, error: bError } = await supabase
    .from('bookings')
    .select('*, listings(*)')
    .eq('id', bookingId)
    .single();

  if (bError || !booking) {
    throw new Error(bError?.message || 'Booking not found');
  }

  // Security check: renter, owner or admin only
  if (booking.renter_id !== user.id && booking.listings?.owner_id !== user.id && user.role !== 'ADMIN') {
    throw new Error('Forbidden: Access denied to this escrow summary');
  }

  // Fetch the captured payments for totalCollected
  const { data: payments, error: pError } = await supabase
    .from('payments')
    .select('amount')
    .eq('booking_id', bookingId)
    .eq('status', 'CAPTURED');

  if (pError) {
    console.warn('[escrow] Failed to retrieve payments for summary:', pError);
  }

  const totalCollected = (payments || []).reduce((sum, p) => sum + Number(p.amount || 0), 0);

  return {
    bookingId: booking.id,
    bookingStatus: booking.status,
    escrowStatus: booking.escrow_status,
    advanceAmount: Number(booking.advance_amount || 0),
    remainingAmount: Number(booking.remaining_amount || 0),
    platformFee: Number(booking.platform_fee || 0),
    gstAmount: Number(booking.gst_amount || 0),
    totalCollected,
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

  const supabase = getSupabaseAdminClient();

  // Fetch the booking details
  const { data: booking, error: bError } = await supabase
    .from('bookings')
    .select('*, listings(*)')
    .eq('id', data.bookingId)
    .single();

  if (bError || !booking) {
    throw new Error('Booking not found');
  }

  // Permission check
  if (data.openedByRole === 'RENTER' && booking.renter_id !== user.id) {
    throw new Error('Forbidden: Renter authorization check failed');
  }
  if (data.openedByRole === 'OWNER' && booking.listings?.owner_id !== user.id) {
    throw new Error('Forbidden: Owner authorization check failed');
  }

  // Insert the dispute
  const { data: dispute, error: dError } = await supabase
    .from('disputes')
    .insert({
      booking_id: data.bookingId,
      opened_by: user.id,
      opened_by_role: data.openedByRole,
      reason_code: data.reasonCode,
      description: data.description,
      evidence_urls: data.evidenceUrls || [],
      status: 'OPEN',
    })
    .select()
    .single();

  if (dError) {
    console.error('Failed to open dispute in database:', dError);
    throw dError;
  }

  // Update booking status and place escrow on hold
  await supabase
    .from('bookings')
    .update({
      status: 'DISPUTED',
      escrow_status: 'ON_HOLD',
      updated_at: new Date().toISOString(),
    })
    .eq('id', data.bookingId);

  // Send notification to the opposing party
  const notifyUserId = data.openedByRole === 'RENTER' ? booking.listings.owner_id : booking.renter_id;
  await supabase.from('notifications').insert({
    user_id: notifyUserId,
    title: 'Dispute Raised',
    message: `A dispute has been raised on booking #${booking.id.substring(0, 8)}. Escrow funds are on hold.`,
    type: 'DISPUTE',
    is_read: false,
    created_at: new Date().toISOString(),
  });

  revalidatePath(`/my-bookings`);
  revalidatePath(`/owner/bookings`);
  revalidatePath(`/checkout/${data.bookingId}`);

  return dispute;
}

export async function getDisputesAction(bookingId: string) {
  const user = await getCurrentUser();
  if (!user) throw new Error('Unauthorized');

  const supabase = getSupabaseAdminClient();

  const { data: disputes, error } = await supabase
    .from('disputes')
    .select('*')
    .eq('booking_id', bookingId)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Failed to fetch disputes for booking:', error);
    throw error;
  }

  return disputes || [];
}

