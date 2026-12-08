// src/app/api/payments/cancel-pending/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/auth/requireSession';

const CancelPendingSchema = z.object({
  bookingId: z.string().uuid('Invalid bookingId: must be a valid UUID'),
});

export async function POST(request: Request) {
  try {
    let rawBody: unknown;
    try {
      rawBody = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON request payload' }, { status: 400 });
    }

    const parsed = CancelPendingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'bookingId is required' },
        { status: 400 }
      );
    }

    const { bookingId } = parsed.data;

    // Verify caller via SSR cookies first, falling back to Bearer/custom session cookie
    let callerId: string | null = null;
    try {
      const supabase = await createServerSupabaseClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (!authError && user?.id) {
        callerId = user.id;
      }
    } catch {
      // SSR cookie store unavailable; fall through to requireSession
    }

    if (!callerId) {
      const { session, errorResponse } = await requireSession(request);
      if (errorResponse || !session) {
        return errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      callerId = session.userId;
    }

    const adminClient = getSupabaseAdminClient();

    // Only delete if:
    // 1. The booking exists
    // 2. The caller is the renter who created the booking
    // 3. Status is PENDING_PAYMENT (never delete confirmed bookings)
    const { data: booking, error: fetchError } = await adminClient
      .from('bookings')
      .select('id, renter_id, status')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchError) {
      console.error('[cancel-pending] Failed to fetch booking:', fetchError);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    if (!booking) {
      return NextResponse.json({ success: true, deleted: false });
    }

    if (booking.renter_id !== callerId) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (booking.status !== 'PENDING_PAYMENT') {
      return NextResponse.json({ success: true, deleted: false });
    }

    // 1. Delete associated row in liability_acceptances
    const { error: deleteLiabilityError } = await adminClient
      .from('liability_acceptances')
      .delete()
      .eq('booking_intent_id', bookingId);

    if (deleteLiabilityError) {
      console.error('[cancel-pending] Failed to delete liability acceptance:', deleteLiabilityError);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    // 2. Delete booking record atomically scoped to renter and PENDING_PAYMENT
    const { error: deleteBookingError } = await adminClient
      .from('bookings')
      .delete()
      .eq('id', bookingId)
      .eq('renter_id', callerId)
      .eq('status', 'PENDING_PAYMENT');

    if (deleteBookingError) {
      console.error('[cancel-pending] Failed to delete booking:', deleteBookingError);
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
    }

    return NextResponse.json({ success: true, deleted: true });
  } catch (err) {
    console.error('[cancel-pending] Unexpected error', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
