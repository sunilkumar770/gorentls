/**
 * GoRentls Vehicle Payments Engine — Transactional Outbox Worker
 * Asynchronously processes gateway capture events, updates FY tax accumulators,
 * posts balanced Journal #1, and transitions bookings to CONFIRMED.
 */

import crypto from 'crypto';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { assertBalancedPostings, LedgerPosting } from './money';

export interface ProcessOutboxEventResult {
  eventId: string;
  status: 'PROCESSED' | 'FAILED' | 'SKIPPED';
  bookingId?: string;
  journalId?: string;
  error?: string;
}

/**
 * Derives current Indian Financial Year (e.g. '2026-27').
 */
export function getCurrentFinancialYear(date: Date = new Date()): string {
  const month = date.getMonth(); // 0 = Jan, 3 = April
  const year = date.getFullYear();
  if (month >= 3) {
    const nextYearShort = String((year + 1) % 100).padStart(2, '0');
    return `${year}-${nextYearShort}`;
  } else {
    const curYearShort = String(year % 100).padStart(2, '0');
    return `${year - 1}-${curYearShort}`;
  }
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

  const bookingId = payload.bookingId || payload?.payload?.payment?.entity?.notes?.bookingId;
  const paymentOrderId = payload.paymentOrderId || payload?.payload?.payment?.entity?.order_id;
  const transferId = payload.transferId || payload?.payload?.payment?.entity?.transfers?.[0]?.id || `trf_${crypto.randomBytes(6).toString('hex')}`;

  if (!bookingId && !paymentOrderId) {
    return {
      eventId,
      status: 'FAILED',
      error: 'MISSING_BOOKING_IDENTIFIER_IN_PAYLOAD',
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
      error: bookingErr ? bookingErr.message : 'BOOKING_NOT_FOUND',
    };
  }

  // Idempotency: If already CONFIRMED or beyond, return PROCESSED
  if (booking.booking_status !== 'AWAITING_PAYMENT') {
    return {
      eventId,
      status: 'SKIPPED',
      bookingId: booking.id,
    };
  }

  const fy = getCurrentFinancialYear();

  // 2. Update store FY tax accumulator
  const tdsBasePaise = booking.tax_computation_snapshot?.tdsBasePaise || booking.base_rental_paise;

  const { data: accumulator } = await supabase
    .from('store_fy_tax_accumulators')
    .select('*')
    .eq('store_id', booking.store_id)
    .eq('financial_year', fy)
    .maybeSingle();

  if (accumulator) {
    await supabase
      .from('store_fy_tax_accumulators')
      .update({
        cumulative_gross_paise_fy: accumulator.cumulative_gross_paise_fy + tdsBasePaise,
        updated_at: new Date().toISOString(),
      })
      .eq('id', accumulator.id);
  } else {
    await supabase.from('store_fy_tax_accumulators').insert({
      store_id: booking.store_id,
      financial_year: fy,
      cumulative_gross_paise_fy: tdsBasePaise,
      net_tds_deducted_paise_fy: 0,
    });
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
