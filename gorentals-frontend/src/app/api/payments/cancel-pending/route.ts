// src/app/api/payments/cancel-pending/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createApiHandler } from '@/lib/api/createApiHandler';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { requireSession } from '@/lib/auth/requireSession';

const CancelPendingSchema = z.object({
  bookingId: z.string().uuid('Invalid bookingId: must be a valid UUID'),
});

export const POST = createApiHandler({
  auth: 'public',
  bodySchema: CancelPendingSchema,
  handler: async ({ req, body }) => {
    const { bookingId } = body;
    const adminClient = getSupabaseAdminClient();

    // Verify caller via SSR cookies first, enforcing DB is_active check
    let callerId: string | null = null;
    try {
      const supabase = await createServerSupabaseClient();
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (!authError && user?.id) {
        const { data: dbUser, error: dbErr } = await adminClient
          .from('users')
          .select('id, is_active')
          .eq('id', user.id)
          .maybeSingle();

        if (dbErr) {
          console.error('[cancel-pending] Failed to verify user status:', dbErr);
          return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
        }
        if (!dbUser || dbUser.is_active === false || dbUser.is_active === null) {
          return NextResponse.json({ error: 'Forbidden: Account is deactivated' }, { status: 403 });
        }
        callerId = dbUser.id;
      }
    } catch {
      // SSR cookie store unavailable; fall through to requireSession
    }

    if (!callerId) {
      const { session, errorResponse } = await requireSession(req);
      if (errorResponse || !session) {
        return errorResponse || NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      callerId = session.userId;
    }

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
  },
});
