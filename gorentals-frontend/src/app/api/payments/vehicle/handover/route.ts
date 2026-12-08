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
    const { bookingId, handoverOtp, drivingLicenceVerified, odometerReadingKm, fuelLevelPct, inspectionPhotos } = body;

    if (!bookingId || !handoverOtp || drivingLicenceVerified !== true) {
      return NextResponse.json(
        {
          error: 'Bad Request',
          message: 'bookingId, valid handoverOtp, and drivingLicenceVerified=true are required',
        },
        { status: 400 }
      );
    }

    const supabase = getSupabaseAdminClient();

    // 3. Fetch vehicle booking
    const { data: booking, error: bookingErr } = await supabase
      .from('vehicle_bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (bookingErr || !booking) {
      return NextResponse.json({ error: 'Not Found', message: 'Booking not found' }, { status: 404 });
    }

    // 3b. Verify Handover OTP against booking record (VULN-05 & SEC-06)
    if (!booking.handover_otp || String(booking.handover_otp).trim() !== String(handoverOtp).trim()) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Invalid or unverified handover OTP' },
        { status: 401 }
      );
    }

    // 4. Verify caller is store owner or admin
    if (booking.store_id !== userClaims.sub && userClaims.role !== 'ADMIN' && userClaims.role !== 'SUPER_ADMIN') {
      return NextResponse.json({ error: 'Forbidden', message: 'Only the vehicle owner can execute handover' }, { status: 403 });
    }

    if (booking.booking_status !== 'CONFIRMED') {
      return NextResponse.json(
        {
          error: 'Conflict',
          message: `Booking must be in CONFIRMED status to execute handover (current: ${booking.booking_status})`,
        },
        { status: 409 }
      );
    }

    // 5. Post Double-Entry Ledger Journal #2 (Handover & Settlement Release)
    const { data: journal, error: journalErr } = await supabase
      .from('ledger_journals')
      .insert({
        booking_id: booking.id,
        journal_type: 'VEHICLE_HANDOVER',
        description: `Vehicle handed over at odometer=${odometerReadingKm || 'N/A'}, fuel=${fuelLevelPct || 100}%`,
      })
      .select('id')
      .single();

    if (journalErr || !journal) {
      console.error('[vehicle-handover-api] Failed to create handover journal:', journalErr);
      return NextResponse.json(
        { error: 'Database Error', message: 'Failed to create handover journal' },
        { status: 500 }
      );
    }

    const unearnedRental = booking.base_rental_paise + booking.total_rental_gst_paise;
    const netStore = booking.net_store_settlement_paise;
    const tds = booking.income_tax_tds_paise || 0;
    const tcsTotal = booking.total_gst_tcs_paise || 0;

    const snapshot = booking.tax_computation_snapshot || {};
    const tcsCgst = snapshot.tcsCgstPaise || Math.round(tcsTotal / 2);
    const tcsSgst = snapshot.tcsSgstPaise || (tcsTotal - tcsCgst);
    const tcsIgst = snapshot.tcsIgstPaise || 0;

    const postings: LedgerPosting[] = [
      {
        accountCode: 'UNEARNED_RENTAL_ESCROW',
        direction: 'DEBIT',
        amountPaise: unearnedRental,
      },
      {
        accountCode: 'STORE_PAYABLE_NET',
        direction: 'CREDIT',
        amountPaise: netStore,
      },
    ];

    if (tds > 0) {
      postings.push({
        accountCode: 'TDS_194O_PAYABLE_GOVT',
        direction: 'CREDIT',
        amountPaise: tds,
      });
    }

    if (tcsIgst > 0) {
      postings.push({
        accountCode: 'TCS_IGST_PAYABLE_GOVT',
        direction: 'CREDIT',
        amountPaise: tcsIgst,
      });
    } else {
      if (tcsCgst > 0) {
        postings.push({
          accountCode: 'TCS_CGST_PAYABLE_GOVT',
          direction: 'CREDIT',
          amountPaise: tcsCgst,
        });
      }
      if (tcsSgst > 0) {
        postings.push({
          accountCode: 'TCS_SGST_PAYABLE_GOVT',
          direction: 'CREDIT',
          amountPaise: tcsSgst,
        });
      }
    }

    // Verify debit/credit balance
    assertBalancedPostings(postings, journal.id);

    const postingRows = postings.map((p) => ({
      journal_id: journal.id,
      account_code: p.accountCode,
      direction: p.direction,
      amount_paise: p.amountPaise,
    }));

    const { error: postingErr } = await supabase.from('ledger_postings').insert(postingRows);
    if (postingErr) {
      console.error('[vehicle-handover-api] Failed to insert handover postings:', postingErr);
      return NextResponse.json(
        { error: 'Database Error', message: 'Failed to insert handover postings' },
        { status: 500 }
      );
    }

    // 6. Release Route Escrow Hold
    if (booking.route_transfer_id) {
      try {
        await razorpayRouteClient.releaseRouteHold({
          transferId: booking.route_transfer_id,
          amountPaise: booking.net_store_settlement_paise,
        });
      } catch (err: any) {
        console.error('[vehicle-handover-api] Route release warning:', err);
      }
    }

    // 7. Transition booking to HANDED_OVER
    await supabase
      .from('vehicle_bookings')
      .update({
        booking_status: 'HANDED_OVER',
        route_on_hold: false,
        handover_completed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', booking.id);

    return NextResponse.json(
      {
        bookingId: booking.id,
        bookingStatus: 'HANDED_OVER',
        journalId: journal.id,
        settlementReleasedPaise: booking.net_store_settlement_paise,
        tdsWithheldPaise: tds,
        tcsWithheldPaise: tcsTotal,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('[vehicle-handover-api] Unexpected error:', err);
    return NextResponse.json({ error: 'Internal Server Error', message: 'Handover processing failed' }, { status: 500 });
  }
}
