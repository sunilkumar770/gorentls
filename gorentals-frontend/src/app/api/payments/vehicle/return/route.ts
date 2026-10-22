import { NextResponse } from 'next/server';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken } from '@/utils/jwt';
import { assertBalancedPostings, LedgerPosting } from '@/lib/payments/money';
import { razorpayRouteClient } from '@/lib/payments/razorpayClient';

export async function POST(req: Request) {
  try {
    // 1. Authenticate store owner
    const authHeader = req.headers.get('Authorization');
    const token = authHeader?.split(' ')[1];
    if (!token) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Missing Authorization header' }, { status: 401 });
    }

    const userClaims = await verifyAndParseToken(token);
    if (!userClaims) {
      return NextResponse.json({ error: 'Unauthorized', message: 'Invalid or expired token' }, { status: 401 });
    }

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

    if (booking.store_id !== userClaims.sub && userClaims.role !== 'ADMIN') {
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

    // 4. Scenario A: Clean Return (No damage claim)
    if (!claimRaised) {
      // Initiate 100% refund of security deposit via Payment Aggregator
      let refundRef = 'rfnd_simulated';
      if (deposit > 0 && booking.payment_order_id) {
        try {
          const rfnd = await razorpayRouteClient.initiateRefund({
            paymentId: booking.payment_order_id,
            amountPaise: deposit,
            notes: { bookingId: booking.id, type: 'CLEAN_RETURN_DEPOSIT_REFUND' },
          });
          refundRef = rfnd.refundId;
        } catch (err: any) {
          console.error('[vehicle-return-api] Deposit refund warning:', err);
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
    const claimAmount = Math.min(deposit, Number(damageClaimPaise || 0));
    const undisputedRefund = deposit - claimAmount;

    // Refund undisputed portion immediately to renter
    if (undisputedRefund > 0 && booking.payment_order_id) {
      try {
        await razorpayRouteClient.initiateRefund({
          paymentId: booking.payment_order_id,
          amountPaise: undisputedRefund,
          notes: { bookingId: booking.id, type: 'UNDISPUTED_PARTIAL_DEPOSIT_REFUND' },
        });
      } catch (err: any) {
        console.error('[vehicle-return-api] Partial refund warning:', err);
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
    return NextResponse.json({ error: 'Internal Server Error', message: err.message }, { status: 500 });
  }
}
