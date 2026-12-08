import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyHybridRequestAuth } from '@/lib/auth/verifyHybridRequestAuth';
import { assertBalancedPostings, LedgerPosting } from '@/lib/payments/money';
import { razorpayRouteClient } from '@/lib/payments/razorpayClient';

export async function POST(req: Request) {
  try {
    if (
      process.env.ENABLE_VEHICLE_V2_PAYMENTS === 'false' ||
      (process.env.NODE_ENV !== 'test' && process.env.ENABLE_VEHICLE_V2_PAYMENTS !== 'true')
    ) {
      return NextResponse.json(
        { error: 'Vehicle V2 payments engine is retired/disabled', code: 'VEHICLE_V2_DISABLED' },
        { status: 410 }
      );
    }

    // 1. Authenticate store owner via hybrid auth (Bearer token or cookie)
    const { auth, errorResponse } = await verifyHybridRequestAuth(req);
    if (errorResponse || !auth) {
      return errorResponse || NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const userClaims = { sub: auth.user.id, role: auth.role };

    // 2. Parse request payload
    const body = await req.json();
    const { bookingId, claimRaised, damageClaimPaise, odometerReadingKm, fuelLevelPct, damageEvidencePhotos } = body;

    if (!bookingId) {
      return NextResponse.json({ error: 'Bad Request', message: 'bookingId is required' }, { status: 400 });
    }

    const supabase = getSupabaseAdminClient();

    // 3. Fetch booking
    const { data: booking, error: bookingErr } = await supabase
      .from('vehicle_bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (bookingErr || !booking) {
      return NextResponse.json({ error: 'Not Found', message: 'Booking not found' }, { status: 404 });
    }

    if (booking.store_id !== userClaims.sub && userClaims.role !== 'ADMIN' && userClaims.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ error: 'Forbidden', message: 'Only the vehicle owner can complete vehicle return' }, { status: 403 });
    }

    if (booking.booking_status !== 'HANDED_OVER') {
      return NextResponse.json(
        {
          error: 'Conflict',
          message: `Booking must be in HANDED_OVER status to complete return (current: ${booking.booking_status})`,
        },
        { status: 409 }
      );
    }

    const deposit = booking.security_deposit_paise;

async function resolveBookingPaymentId(supabase: any, booking: any): Promise<string | null> {
  if (booking.payment_id && typeof booking.payment_id === 'string' && !booking.payment_id.startsWith('order_')) {
    return booking.payment_id;
  }
  const { data: paymentRecord } = await supabase
    .from('payments')
    .select('razorpay_payment_id')
    .eq('booking_id', booking.id)
    .in('status', ['captured', 'authorized', 'SUCCESS', 'PAID', 'COMPLETED'])
    .order('created_at', { ascending: false })
    .maybeSingle();

  if (paymentRecord?.razorpay_payment_id && !paymentRecord.razorpay_payment_id.startsWith('order_')) {
    return paymentRecord.razorpay_payment_id;
  }

  if (booking.payment_id && typeof booking.payment_id === 'string' && !booking.payment_id.startsWith('order_')) {
    return booking.payment_id;
  }
  return null;
}

    // 4. Scenario A: Clean Return (No damage claim)
    if (!claimRaised) {
      // Initiate 100% refund of security deposit via Payment Aggregator
      let refundRef = 'rfnd_simulated';
      if (deposit > 0) {
        const paymentId = await resolveBookingPaymentId(supabase, booking);
        if (!paymentId) {
          console.error('[vehicle-return-api] Cannot process clean return refund: No valid payment ID found for booking', booking.id);
          return NextResponse.json({
            error: 'Payment ID Not Found',
            message: 'Unable to process deposit refund: No valid payment transaction found for this booking.'
          }, { status: 500 });
        }

        try {
          const rfnd = await razorpayRouteClient.initiateRefund({
            paymentId,
            amountPaise: deposit,
            notes: { bookingId: booking.id, type: 'CLEAN_RETURN_DEPOSIT_REFUND' },
          });
          if (!rfnd || !rfnd.refundId) {
            throw new Error('Payment gateway failed to issue refund');
          }
          refundRef = rfnd.refundId;
        } catch (err: any) {
          console.error('[vehicle-return-api] Deposit refund failed:', err);
          return NextResponse.json({
            error: 'Refund Failed',
            message: 'Deposit refund via payment aggregator failed'
          }, { status: 500 });
        }
      }

      // Post Clean Return Journal
      if (deposit > 0) {
        const { data: journal } = await supabase
          .from('ledger_journals')
          .insert({
            booking_id: booking.id,
            journal_type: 'DEPOSIT_REFUND',
            description: '100% clean vehicle return deposit release',
          })
          .select('id')
          .single();

        if (journal) {
          const postings: LedgerPosting[] = [
            {
              accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY',
              direction: 'DEBIT',
              amountPaise: deposit,
            },
            {
              accountCode: 'PA_ESCROW_CLEARING',
              direction: 'CREDIT',
              amountPaise: deposit,
            },
          ];

          assertBalancedPostings(postings, journal.id);

          await supabase.from('ledger_postings').insert(
            postings.map((p) => ({
              journal_id: journal.id,
              account_code: p.accountCode,
              direction: p.direction,
              amount_paise: p.amountPaise,
            }))
          );
        }
      }

      // Transition booking to COMPLETED
      await supabase
        .from('vehicle_bookings')
        .update({
          booking_status: 'COMPLETED',
          return_completed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', booking.id);

      return NextResponse.json(
        {
          bookingId: booking.id,
          bookingStatus: 'COMPLETED',
          depositRefundedPaise: deposit,
          refundReference: refundRef,
        },
        { status: 200 }
      );
    }

    // 5. Scenario B: Documented Damage / Excess Claim
    const parsedClaimPaise = Number(damageClaimPaise ?? 0);
    if (!Number.isFinite(parsedClaimPaise) || parsedClaimPaise < 0) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'damageClaimPaise must be a non-negative number' },
        { status: 400 }
      );
    }
    const claimAmount = Math.min(deposit, Math.round(parsedClaimPaise));
    const undisputedRefund = deposit - claimAmount;

    // Refund undisputed portion immediately to renter
    if (undisputedRefund > 0) {
      const paymentId = await resolveBookingPaymentId(supabase, booking);
      if (!paymentId) {
        console.error('[vehicle-return-api] Cannot process partial refund: No valid payment ID found for booking', booking.id);
        return NextResponse.json({
          error: 'Payment ID Not Found',
          message: 'Unable to process partial deposit refund: No valid payment transaction found for this booking.'
        }, { status: 500 });
      }

      try {
        const rfnd = await razorpayRouteClient.initiateRefund({
          paymentId,
          amountPaise: undisputedRefund,
          notes: { bookingId: booking.id, type: 'UNDISPUTED_PARTIAL_DEPOSIT_REFUND' },
        });
        if (!rfnd || !rfnd.refundId) {
          throw new Error('Payment gateway failed to issue partial refund');
        }
      } catch (err: any) {
        console.error('[vehicle-return-api] Partial refund failed:', err);
        return NextResponse.json({
          error: 'Refund Failed',
          message: 'Undisputed partial deposit refund failed'
        }, { status: 500 });
      }
    }

    // Post Damage Claim Disputed Hold Journal
    const { data: journal } = await supabase
      .from('ledger_journals')
      .insert({
        booking_id: booking.id,
        journal_type: 'DAMAGE_CLAIM_HOLD',
        description: `Disputed damage excess claim: ${claimAmount} paise held, ${undisputedRefund} paise refunded`,
      })
      .select('id')
      .single();

    if (journal) {
      const postings: LedgerPosting[] = [
        {
          accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY',
          direction: 'DEBIT',
          amountPaise: deposit,
        },
      ];

      if (undisputedRefund > 0) {
        postings.push({
          accountCode: 'PA_ESCROW_CLEARING',
          direction: 'CREDIT',
          amountPaise: undisputedRefund,
        });
      }

      if (claimAmount > 0) {
        postings.push({
          accountCode: 'DISPUTED_ESCROW_HOLD',
          direction: 'CREDIT',
          amountPaise: claimAmount,
        });
      }

      assertBalancedPostings(postings, journal.id);

      await supabase.from('ledger_postings').insert(
        postings.map((p) => ({
          journal_id: journal.id,
          account_code: p.accountCode,
          direction: p.direction,
          amount_paise: p.amountPaise,
        }))
      );
    }

    // Transition booking to DISPUTED
    await supabase
      .from('vehicle_bookings')
      .update({
        booking_status: 'DISPUTED',
        return_completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', booking.id);

    return NextResponse.json(
      {
        bookingId: booking.id,
        bookingStatus: 'DISPUTED',
        undisputedRefundPaise: undisputedRefund,
        disputedHoldPaise: claimAmount,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('[vehicle-return-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Return processing failed' }, { status: 500 });
  }
}
