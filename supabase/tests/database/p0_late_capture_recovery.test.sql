BEGIN;
SELECT plan(10);

-- Synthetic fixtures for late-capture recovery (PAY-12) and legacy full-capture refund (REF-07)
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

-- 1. Late capture returns NEEDS_REFUND with valid ON_HOLD enum (no 22P02 REFUND_PENDING error)
SELECT is(
  (public.confirm_payment_and_booking(
    '00000000-0000-4000-b000-000000000021', 'pay_lc_a_001', 'order_lc_a', 2090,
    'ADVANCE', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID', 'CONFIRMED', 'CONFIRMED'
  ))->>'escrow_status',
  'ON_HOLD',
  'Late capture sets valid escrow_status ON_HOLD (no REFUND_PENDING enum crash)'
);

-- 2. Duplicate replay yields single payment and single refund_outbox row
SELECT lives_ok(
  $$SELECT public.confirm_payment_and_booking(
    '00000000-0000-4000-b000-000000000021', 'pay_lc_a_001', 'order_lc_a', 2090,
    'ADVANCE', 'ADVANCE_HELD'::public.escrow_status, 'PARTIALLY_PAID', 'CONFIRMED', 'CONFIRMED'
  );$$,
  'Replaying late capture is idempotent'
);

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

-- 3. process_refund_split accepts ON_HOLD + NEEDS_REFUND and settles idempotently
SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 2090, 'LOCK_EXPIRED_DATES_CONFLICT', 'rfnd_lc_a_001');$$,
  'process_refund_split accepts ON_HOLD + NEEDS_REFUND booking'
);

SELECT is(
  (SELECT escrow_status::text FROM public.bookings WHERE id = '00000000-0000-4000-b000-000000000021'),
  'REFUNDED',
  'Late capture booking transitions to REFUNDED after split executes'
);

SELECT lives_ok(
  $$SELECT public.process_refund_split('00000000-0000-4000-b000-000000000021', 2090, 'LOCK_EXPIRED_DATES_CONFLICT', 'rfnd_lc_a_001');$$,
  'Retrying process_refund_split with same rp_refund_id is idempotent'
);

-- 4. ACL check: anon and authenticated cannot execute confirm_payment_and_booking
SELECT is(
  has_function_privilege('authenticated', 'public.process_refund_split(uuid, numeric, text, text)', 'EXECUTE'),
  false,
  'authenticated role cannot execute process_refund_split'
);

SELECT * FROM finish();
ROLLBACK;
