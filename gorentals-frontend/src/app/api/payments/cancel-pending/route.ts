// src/app/api/payments/cancel-pending/route.ts
import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { bookingId } = body;

    if (!bookingId || typeof bookingId !== 'string') {
      return NextResponse.json(
        { error: 'bookingId is required' },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();

    // Verify caller is authenticated
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Only delete if:
    // 1. The booking exists
    // 2. Status is PENDING_PAYMENT (never delete confirmed bookings)
    // 3. The caller is the renter who created the booking
    const { data: booking, error: fetchError } = await supabase
      .from('bookings')
      .select('id, renter_id, status')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchError || !booking) {
      console.log('[cancel-pending] Booking not found:', bookingId);
      return NextResponse.json({ success: true, deleted: false });
    }

    if (booking.renter_id !== user.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (booking.status !== 'PENDING_PAYMENT') {
      console.log('[cancel-pending] Booking is not in PENDING_PAYMENT state, skipping delete:', bookingId);
      return NextResponse.json({ success: true, deleted: false });
    }

    // 1. Delete associated row in liability_acceptances
    const { error: deleteLiabilityError } = await supabase
      .from('liability_acceptances')
      .delete()
      .eq('booking_intent_id', bookingId);

    if (deleteLiabilityError) {
      console.error('[cancel-pending] Failed to delete liability acceptance:', deleteLiabilityError);
      return NextResponse.json({ error: 'Failed to delete liability acceptance' }, { status: 500 });
    }

    // 2. Delete booking record
    const { error: deleteBookingError } = await supabase
      .from('bookings')
      .delete()
      .eq('id', bookingId);

    if (deleteBookingError) {
      console.error('[cancel-pending] Failed to delete booking:', deleteBookingError);
      return NextResponse.json({ error: 'Failed to delete booking' }, { status: 500 });
    }

    console.log('[cancel-pending] Deleted pending reservation to declutter dashboard:', bookingId);
    return NextResponse.json({ success: true, deleted: true });

  } catch (err) {
    console.error('[cancel-pending] Unexpected error', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
