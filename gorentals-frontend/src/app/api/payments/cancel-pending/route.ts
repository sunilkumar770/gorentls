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

    // Only cancel if:
    // 1. The booking exists
    // 2. Status is PENDING_PAYMENT (never cancel confirmed bookings)
    // 3. The caller is the renter who created the booking
    const { data: updated, error: updateError } = await supabase
      .from('bookings')
      .update({
        status: 'CANCELLED',
        cancellation_reason: 'USER_DISMISSED',
        updated_at: new Date().toISOString()
      })
      .eq('id', bookingId)
      .eq('renter_id', user.id)
      .eq('status', 'PENDING_PAYMENT')
      .select('id')
      .maybeSingle(); // Use maybeSingle to prevent throwing if not found

    if (updateError || !updated) {
      // Not an error — booking may already be cancelled or confirmed
      // Return 200 so the frontend doesn't show an error to the user
      console.log('[cancel-pending] No update made for booking', bookingId,
        '— may already be resolved or not authorized');
      return NextResponse.json({ success: true, updated: false });
    }

    console.log('[cancel-pending] Booking cancelled by user dismiss', bookingId);
    return NextResponse.json({ success: true, updated: true });

  } catch (err) {
    console.error('[cancel-pending] Unexpected error', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
