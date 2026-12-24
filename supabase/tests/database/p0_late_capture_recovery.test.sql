BEGIN;
SELECT plan(31);

-- Synthetic fixtures for late-capture recovery (PAY-12), payment isolation,
-- partial refunds, legacy full-capture refund (REF-07), and worker claim tokens (OPS-10).
INSERT INTO public.users (id, email, user_type) VALUES
  ('00000000-0000-4000-b000-000000000001', 'lc-owner@example.invalid', 'OWNER'),
  ('00000000-0000-4000-b000-000000000002', 'lc-renter-a@example.invalid', 'RENTER'),
  ('00000000-0000-4000-b000-000000000003', 'lc-renter-b@example.invalid', 'RENTER');

INSERT INTO public.listings (id, owner_id, title, city, category, price_per_day, security_deposit, fleet_total_units, fleet_active_units)
VALUES ('00000000-0000-4000-b000-000000000010', '00000000-0000-4000-b000-000000000001', 'Single Unit Car', 'Hyderabad', 'cars', 10000, 5000, 1, 1);

-- Booking A: expired hold (2,090 INR = 209,000 paise)
INSERT INTO public.bookings (
  id, listing_id, renter_id, start_date, end_date, total_days,
  status, booking_status, escrow_status, payment_status,
  rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
  base_rental_paise, deposit_paise, platform_fee_paise, total_trip_paise, advance_amount_paise, balance_handover_paise,
  lock_expires_at, razorpay_order_id, units_requested
) VALUES (
  '00000000-0000-4000-b000-000000000021', '00000000-0000-4000-b000-000000000010', '00000000-0000-4000-b000-000000000002',
  current_date + 10, current_date + 11, 1,
  'EXPIRED', 'EXPIRED', 'PENDING'::public.escrow_status, 'PENDING',
  10000, 0, 500, 10500, 2090, 8410,
  1000000, 0, 50000, 1050000, 209000, 841000,
  now() - interval '15 minutes', 'order_lc_a', 1
);

-- Booking B: acquired the sole unit after A expired
INSERT INTO public.bookings (
  id, listing_id, renter_id, start_date, end_date, total_days,
  status, booking_status, escrow_status, payment_status,
  rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
  units_requested
) VALUES (
  '00000000-0000-4000-b000-000000000022', '00000000-0000-4000-b000-000000000010', '00000000-0000-4000-b000-000000000003',
  current_date + 10, current_date + 11, 1,
  'CONFIRMED', 'CONFIRMED', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID',
  10000, 5000, 500, 15500, 7100, 8400, 1
);

-- Booking C: unrelated ON_HOLD booking (dispute/manual hold, NOT NEEDS_REFUND)
INSERT INTO public.bookings (
  id, listing_id, renter_id, start_date, end_date, total_days,
  status, booking_status, escrow_status, payment_status,
  rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
  units_requested
) VALUES (
  '00000000-0000-4000-b000-000000000023', '00000000-0000-4000-b000-000000000010', '00000000-0000-4000-b000-000000000002',
  current_date + 20, current_date + 21, 1,
  'CONFIRMED', 'CONFIRMED', 'ON_HOLD'::public.escrow_status, 'PARTIALLY_PAID',
  10000, 5000, 500, 15500, 7100, 8400, 1
);

-- Booking D: legacy full capture (15,500 INR = 1,550,000 paise) with stale advance_amount=7,100
INSERT INTO public.bookings (
  id, listing_id, renter_id, start_date, end_date, total_days,
  status, booking_status, escrow_status, payment_status,
  rental_amount, security_deposit, platform_fee, total_amount, advance_amount, remaining_amount,
  units_requested
) VALUES (
  '00000000-0000-4000-b000-000000000024', '00000000-0000-4000-b000-000000000010', '00000000-0000-4000-b000-000000000003',
  current_date + 30, current_date + 31, 1,
  'CANCELLED', 'CANCELLED', 'FULL_HELD'::public.escrow_status, 'PAID',
  10000, 5000, 500, 15500, 7100, 0, 1
);

INSERT INTO public.payments (
  id, booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at
) VALUES (
  gen_random_uuid(), '00000000-0000-4000-b000-000000000024', 'ONLINE', 'order_leg_d', 'pay_leg_d_001', 15500, 'CAPTURED', 'FULL', now(), now()
);

-- Balanced double-entry ledger for Legacy Booking D (5,000 security deposit + 10,500 rental/fee = 15,500)
INSERT INTO public.ledger_transactions (booking_id, account, direction, amount, description, reference_id, created_at) VALUES
  ('00000000-0000-4000-b000-000000000024', 'BANK_SETTLEMENT'::public.ledger_account, 'DEBIT', 15500, 'Legacy full capture settlement', 'pay_leg_d_001', now()),
  ('00000000-0000-4000-b000-000000000024', 'SECURITY_HOLD'::public.ledger_account, 'CREDIT', 5000, 'Legacy security deposit held', 'pay_leg_d_001', now()),
  ('00000000-0000-4000-b000-000000000024', 'RENTER_ESCROW'::public.ledger_account, 'CREDIT', 10500, 'Legacy rental held in escrow', 'pay_leg_d_001', now());

-- 1-2. Late capture sets CANCELLED + ON_HOLD + NEEDS_REFUND (no 22P02 REFUND_PENDING crash)
SELECT is(
  (public.confirm_payment_and_booking(
    '00000000-0000-4000-b000-000000000021', 'pay_lc_a_001', 'order_lc_a', 2090,
    'ADVANCE', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID', 'CONFIRMED', 'CONFIRMED'
  ))->>'escrow_status',
  'ON_HOLD',
  'Late capture sets valid escrow_status ON_HOLD (no REFUND_PENDING enum crash)'
);

SELECT is(
  (SELECT status || '|' || escrow_status::text || '|' || payment_status FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000021'),
  'CANCELLED|ON_HOLD|NEEDS_REFUND',
  'Late capture sets booking to CANCELLED + ON_HOLD + NEEDS_REFUND'
);

-- 3-4. Replaying late capture returns idempotent conflict and NEVER falls through to confirm
SELECT is(
  (SELECT (r->>'error') || '|' || (r->>'idempotent')
   FROM public.confirm_payment_and_booking(
     '00000000-0000-4000-b000-000000000021', 'pay_lc_a_001', 'order_lc_a', 2090,
     'ADVANCE', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID', 'CONFIRMED', 'CONFIRMED'
   ) AS r),
  'LOCK_EXPIRED_DATES_CONFLICT|true',
  'Replaying late capture returns idempotent LOCK_EXPIRED_DATES_CONFLICT'
);

SELECT is(
  (SELECT status || '|' || escrow_status::text || '|' || payment_status FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000021'),
  'CANCELLED|ON_HOLD|NEEDS_REFUND',
  'Replay of late capture KEEPS CANCELLED + ON_HOLD + NEEDS_REFUND'
);

-- 5-8. Payment, outbox, ledger, and Renter B isolation
SELECT is(
  (SELECT COUNT(*)::int FROM public.payments WHERE razorpay_payment_id = 'pay_lc_a_001'),
  1,
  'Exactly one captured payment row recorded for late capture'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.refund_outbox WHERE payment_id = 'pay_lc_a_001' AND amount = 2090),
  1,
  'Exactly one durable refund_outbox row queued for 2090 INR'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.ledger_transactions WHERE reference_id = 'pay_lc_a_001' AND account = 'SECURITY_HOLD'::public.ledger_account),
  0,
  'No fabricated SECURITY_HOLD platform deposit posted on late capture'
);

SELECT is(
  (SELECT status FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000022'),
  'CONFIRMED',
  'Renter B retains CONFIRMED allocation'
);

-- 9. Cross-booking payment_id mismatch rejected
SELECT is(
  (public.confirm_payment_and_booking(
    '00000000-0000-4000-b000-000000000022', 'pay_lc_a_001', 'order_lc_b', 7100,
    'ADVANCE', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID', 'CONFIRMED', 'CONFIRMED'
  ))->>'error',
  'PAYMENT_BOOKING_MISMATCH',
  'p_payment_id belonging to a different booking is rejected with PAYMENT_BOOKING_MISMATCH'
);

-- 10-12. process_refund_split negative guards
SELECT throws_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000023', 1000, 'MANUAL_HOLD_TEST', 'rfnd_hold_001');$$,
  'Cannot refund booking: No funds held in escrow',
  'Unrelated ON_HOLD booking (PARTIALLY_PAID) is rejected by process_refund_split'
);

SELECT throws_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 2090, 'MISSING_REF_TEST', '   ');$$,
  'Provider refund ID is required',
  'Empty p_rp_refund_id is rejected by process_refund_split'
);

SELECT throws_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 0, 'ZERO_AMOUNT_TEST', 'rfnd_zero_001');$$,
  'Refund amount must be positive',
  'Non-positive p_refund_amount is rejected by process_refund_split'
);

-- 13. Concurrent reservation guard: unassociated PENDING outbox row reserves balance
SELECT throws_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 2090, 'UNRESERVED_ATTEMPT', 'rfnd_other_001');$$,
  'Refund amount exceeds available refundable balance',
  'Unbound PENDING refund_outbox row reserves balance against unrelated refund'
);

-- Simulate worker binding rp_refund_id before calling process_refund_split
UPDATE public.refund_outbox
SET status = 'PROCESSING', rp_refund_id = 'rfnd_lc_a_001'
WHERE payment_id = 'pay_lc_a_001';

-- 14-16. Bound late-capture refund succeeds and is idempotent
SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 2090, 'LOCK_EXPIRED_DATES_CONFLICT', 'rfnd_lc_a_001');$$,
  'process_refund_split accepts ON_HOLD + NEEDS_REFUND booking'
);

SELECT is(
  (SELECT escrow_status::text || '|' || payment_status FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000021'),
  'REFUNDED|REFUNDED',
  'Late capture booking transitions to REFUNDED after split executes'
);

SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 2090, 'LOCK_EXPIRED_DATES_CONFLICT', 'rfnd_lc_a_001');$$,
  'Retrying process_refund_split with same rp_refund_id is idempotent'
);

-- 17-23. Legacy 1,550,000p (15500 INR) full capture with stale advance_amount=7100: 3000 -> 4100 -> 8400 -> 0.01 throws
SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000024', 3000, 'PARTIAL_1', 'rfnd_leg_d_001');$$,
  'Legacy full capture partial refund 1 (3000) succeeds'
);

SELECT is(
  (SELECT escrow_status::text FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000024'),
  'PARTIALLY_REFUNDED',
  'Legacy booking transitions to PARTIALLY_REFUNDED after 3000'
);

SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000024', 4100, 'PARTIAL_2', 'rfnd_leg_d_002');$$,
  'Legacy full capture partial refund 2 (4100) succeeds'
);

SELECT is(
  (SELECT escrow_status::text FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000024'),
  'PARTIALLY_REFUNDED',
  'Legacy booking stays PARTIALLY_REFUNDED after 4100 (7100 refunded, 8400 remaining)'
);

SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000024', 8400, 'PARTIAL_3', 'rfnd_leg_d_003');$$,
  'Legacy full capture partial refund 3 (8400) succeeds'
);

SELECT is(
  (SELECT escrow_status::text FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000024'),
  'REFUNDED',
  'Legacy booking transitions to REFUNDED after full 15500 refunded'
);

SELECT throws_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000024', 0.01, 'OVER_REFUND', 'rfnd_leg_d_004');$$,
  'Cannot refund booking: No funds held in escrow',
  'Refunding 0.01 INR (1 paise) past full 15500 capture throws'
);

-- 24. Legacy Booking D double-entry ledger balances net to zero across SECURITY_HOLD, RENTER_ESCROW, and BANK_SETTLEMENT
SELECT is(
  (SELECT
    COALESCE(SUM(CASE WHEN account = 'SECURITY_HOLD'::public.ledger_account THEN CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END ELSE 0 END), 0)::numeric(14,2)::text
    || '|' ||
    COALESCE(SUM(CASE WHEN account = 'RENTER_ESCROW'::public.ledger_account THEN CASE WHEN direction = 'CREDIT' THEN amount ELSE -amount END ELSE 0 END), 0)::numeric(14,2)::text
    || '|' ||
    COALESCE(SUM(CASE WHEN account = 'BANK_SETTLEMENT'::public.ledger_account THEN CASE WHEN direction = 'DEBIT' THEN amount ELSE -amount END ELSE 0 END), 0)::numeric(14,2)::text
   FROM public.ledger_transactions
   WHERE booking_id = '00000000-0000-4000-b000-000000000024'),
  '0.00|0.00|0.00',
  'Legacy full capture ledger nets to 0.00 across SECURITY_HOLD, RENTER_ESCROW, and BANK_SETTLEMENT'
);

-- 25-27. Distinct second late capture on already-cancelled/refunded Booking A is captured, queued, and never confirmed
SELECT is(
  (SELECT (r->>'error') || '|' || (r->>'code') || '|' || (r->>'idempotent')
   FROM public.confirm_payment_and_booking(
     '00000000-0000-4000-b000-000000000021', 'pay_lc_a_002', 'order_lc_a', 2090,
     'ADVANCE', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID', 'CONFIRMED', 'CONFIRMED'
   ) AS r),
  'LOCK_EXPIRED_DATES_CONFLICT|NEEDS_REFUND|false',
  'Distinct second late capture on cancelled/refunded booking queues refund instead of silently dropping'
);

SELECT is(
  (SELECT status || '|' || escrow_status::text || '|' || payment_status FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000021'),
  'CANCELLED|ON_HOLD|NEEDS_REFUND',
  'Second late capture keeps CANCELLED + ON_HOLD and re-marks NEEDS_REFUND'
);

SELECT is(
  (SELECT
    (SELECT COUNT(*)::int FROM public.payments WHERE razorpay_payment_id = 'pay_lc_a_002')::text
    || '|' ||
    (SELECT COUNT(*)::int FROM public.refund_outbox WHERE payment_id = 'pay_lc_a_002' AND amount = 2090)::text
    || '|' ||
    (SELECT COUNT(*)::int FROM public.ledger_transactions WHERE reference_id = 'pay_lc_a_002' AND account = 'SECURITY_HOLD'::public.ledger_account)::text),
  '1|1|0',
  'Second late capture records 1 payment, 1 refund_outbox row, and 0 SECURITY_HOLD rows'
);

-- 28-29. ACL checks
SELECT is(
  has_function_privilege('authenticated', 'public.confirm_payment_and_booking(uuid, text, text, numeric, text, public.escrow_status, text, text, text)', 'EXECUTE'),
  false,
  'authenticated role cannot execute confirm_payment_and_booking'
);

SELECT is(
  has_function_privilege('authenticated', 'public.process_refund_split(uuid, numeric, text, text)', 'EXECUTE'),
  false,
  'authenticated role cannot execute process_refund_split'
);

-- 30-31. Worker claim token columns exist
SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'refund_outbox' AND column_name = 'claim_token'
  ),
  'public.refund_outbox.claim_token column exists'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'payouts' AND column_name = 'claim_token'
  ),
  'public.payouts.claim_token column exists'
);

SELECT * FROM finish();
ROLLBACK;
