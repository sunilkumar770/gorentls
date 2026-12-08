/**
 * GoRentls Vehicle Payments Engine — Transactional Outbox Worker
 * Asynchronously processes gateway capture events, updates FY tax accumulators,
 * posts balanced Journal #1, and transitions bookings to CONFIRMED.
 */

import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import { getIndianFinancialYear } from '@/lib/pricing';
import { assertBalancedPostings, LedgerPosting } from './money';

export interface ProcessOutboxEventResult {
  eventId: string;
  status: 'PROCESSED' | 'FAILED' | 'SKIPPED';
  bookingId?: string;
  journalId?: string;
  error?: string;
}

/**
 * Derives current Indian Financial Year (e.g. '2026-27') using IST (April 1 - March 31).
 */
export function getCurrentFinancialYear(date: Date = new Date()): string {
  const fy = getIndianFinancialYear(date);
  const [startYear, endYear] = fy.split('-');
  return `${startYear}-${endYear.slice(-2)}`;
}

/**
 * Computes an immutable SHA-256 hash for customer tax documents.
 */
export function computeDocumentHash(bookingId: string, documentType: string, grossPaise: number, timestamp: string): string {
  const raw = `${bookingId}:${documentType}:${grossPaise}:${timestamp}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/**
 * Processes a single payment.captured outbox event idempotently.
 */
export async function processPaymentCapturedEvent(
  eventId: string,
  payload: Record<string, any>
): Promise<ProcessOutboxEventResult> {
  const supabase = getSupabaseAdminClient();

  const paymentEntity = payload?.payload?.payment?.entity;
  const bookingId = payload.bookingId || paymentEntity?.notes?.bookingId;
  const paymentOrderId = payload.paymentOrderId || paymentEntity?.order_id;
  const capturedStatus = paymentEntity?.status ?? payload.status;
  const capturedCurrency = paymentEntity?.currency ?? payload.currency;
  const capturedAmount = paymentEntity?.amount ?? payload.amount;
  const transferId = payload.transferId || paymentEntity?.transfers?.[0]?.id || `trf_${crypto.randomBytes(6).toString('hex')}`;

  if (!bookingId && !paymentOrderId) {
    return {
      eventId,
      status: 'FAILED',
      error: 'MISSING_BOOKING_IDENTIFIER_IN_PAYLOAD',
    };
  }

  if (capturedStatus !== undefined && capturedStatus !== 'captured') {
    return {
      eventId,
      status: 'FAILED',
      error: 'PAYMENT_NOT_CAPTURED',
    };
  }

  if (capturedCurrency !== undefined && capturedCurrency !== 'INR') {
    return {
      eventId,
      status: 'FAILED',
      error: 'INVALID_PAYMENT_CURRENCY',
    };
  }

  // 1. Fetch booking record
  let query = supabase.from('vehicle_bookings').select('*');
  if (bookingId) {
    query = query.eq('id', bookingId);
  } else {
    query = query.eq('payment_order_id', paymentOrderId);
  }

  const { data: booking, error: bookingErr } = await query.maybeSingle();

  if (bookingErr || !booking) {
    return {
      eventId,
      status: 'FAILED',
      error: bookingErr ? 'BOOKING_LOOKUP_FAILED' : 'BOOKING_NOT_FOUND',
    };
  }

  if (booking.payment_order_id && paymentOrderId && booking.payment_order_id !== paymentOrderId) {
    return {
      eventId,
      status: 'FAILED',
      bookingId: booking.id,
      error: 'ORDER_ID_MISMATCH',
    };
  }

  if (capturedAmount !== undefined && Number(capturedAmount) !== Number(booking.gross_payment_paise)) {
    return {
      eventId,
      status: 'FAILED',
      bookingId: booking.id,
      error: 'AMOUNT_MISMATCH',
    };
  }

  // Idempotency: If already CONFIRMED or beyond, return SKIPPED
  if (booking.booking_status !== 'AWAITING_PAYMENT') {
    return {
      eventId,
      status: 'SKIPPED',
      bookingId: booking.id,
    };
  }

  const fy = getCurrentFinancialYear();

  // 2. Atomic CAS update for store FY tax accumulator
  const tdsBasePaise = Number(booking.tax_computation_snapshot?.tdsBasePaise ?? booking.base_rental_paise ?? 0);
  let accumulatorUpdated = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: accumulator } = await supabase
      .from('store_fy_tax_accumulators')
      .select('id, cumulative_gross_paise_fy')
      .eq('store_id', booking.store_id)
      .eq('financial_year', fy)
      .maybeSingle();

    if (accumulator) {
      const prevGross = Number(accumulator.cumulative_gross_paise_fy ?? 0);
      const { data: updatedRow, error: updateErr } = await supabase
        .from('store_fy_tax_accumulators')
        .update({
          cumulative_gross_paise_fy: prevGross + tdsBasePaise,
          updated_at: new Date().toISOString(),
        })
        .eq('id', accumulator.id)
        .eq('cumulative_gross_paise_fy', accumulator.cumulative_gross_paise_fy)
        .select('id')
        .maybeSingle();

      if (!updateErr && updatedRow) {
        accumulatorUpdated = true;
        break;
      }
    } else {
      const { error: insertErr } = await supabase.from('store_fy_tax_accumulators').insert({
        store_id: booking.store_id,
        financial_year: fy,
        cumulative_gross_paise_fy: tdsBasePaise,
        net_tds_deducted_paise_fy: 0,
      });

      if (!insertErr) {
        accumulatorUpdated = true;
        break;
      }
      // Unique constraint conflict -> retry loop to update existing row
    }
  }

  if (!accumulatorUpdated) {
    return {
      eventId,
      status: 'FAILED',
      bookingId: booking.id,
      error: 'FAILED_TO_UPDATE_TAX_ACCUMULATOR',
    };
  }

  // 3. Post Double-Entry Journal #1 (Payment Capture)
  const { data: journal, error: journalErr } = await supabase
    .from('ledger_journals')
    .insert({
      booking_id: booking.id,
      journal_type: 'BOOKING_CONFIRMATION',
      description: 'Initial customer payment captured in PA escrow',
    })
    .select('id')
    .single();

  if (journalErr || !journal) {
    return {
      eventId,
      status: 'FAILED',
      bookingId: booking.id,
      error: `FAILED_TO_CREATE_JOURNAL: ${journalErr?.message}`,
    };
  }

  const unearnedRental = booking.base_rental_paise + booking.total_rental_gst_paise;
  const deposit = booking.security_deposit_paise;
  const gross = booking.gross_payment_paise;

  const postings: LedgerPosting[] = [
    {
      accountCode: 'PA_ESCROW_CLEARING',
      direction: 'DEBIT',
      amountPaise: gross,
    },
    {
      accountCode: 'UNEARNED_RENTAL_ESCROW',
      direction: 'CREDIT',
      amountPaise: unearnedRental,
    },
    {
      accountCode: 'REFUNDABLE_DEPOSIT_ESCROW_LIABILITY',
      direction: 'CREDIT',
      amountPaise: deposit,
    },
  ];

  // Verify memory balance before writing
  assertBalancedPostings(postings, journal.id);

  const postingRows = postings.map((p) => ({
    journal_id: journal.id,
    account_code: p.accountCode,
    direction: p.direction,
    amount_paise: p.amountPaise,
  }));

  const { error: postingErr } = await supabase.from('ledger_postings').insert(postingRows);

  if (postingErr) {
    return {
      eventId,
      status: 'FAILED',
      bookingId: booking.id,
      journalId: journal.id,
      error: `FAILED_TO_INSERT_POSTINGS: ${postingErr.message}`,
    };
  }

  // 4. Update booking state to CONFIRMED
  const docHash = computeDocumentHash(
    booking.id,
    booking.customer_document_type,
    booking.gross_payment_paise,
    new Date().toISOString()
  );

  await supabase
    .from('vehicle_bookings')
    .update({
      booking_status: 'CONFIRMED',
      route_transfer_id: transferId,
      customer_document_hash: docHash,
      updated_at: new Date().toISOString(),
    })
    .eq('id', booking.id);

  // 5. Mark outbox event as PROCESSED
  await supabase
    .from('transactional_outbox')
    .update({
      status: 'PROCESSED',
      processed_at: new Date().toISOString(),
    })
    .eq('id', eventId);

  return {
    eventId,
    status: 'PROCESSED',
    bookingId: booking.id,
    journalId: journal.id,
  };
}
