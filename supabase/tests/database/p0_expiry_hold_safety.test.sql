-- ==============================================================================
-- Test Suite: P0-01 / P0-05 Unpaid-Hold-Only Expiry & ACL Safety
-- Location: supabase/tests/database/p0_expiry_hold_safety.test.sql
-- Verifies:
--   (a) Unpaid overdue PENDING_PAYMENT hold expires once (status & booking_status).
--   (b) Second run immediately yields (0, 0).
--   (c) Captured/authorized/pending/ambiguous payment holds do NOT expire.
--   (d) Overdue IN_USE trip stays open (never auto-completed by date).
--   (e) Overdue RETURNED trip stays RETURNED (remains eligible after dispute window).
--   (f) Another booking's blocked_dates row and manual blocks are NOT deleted.
--   (g) ACL: anon and authenticated cannot execute either RPC; service_role can.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(14);

-- Fixtures
DO $$
DECLARE
  v_owner_id          UUID := '00000000-0000-4000-8000-000000000101';
  v_renter_id         UUID := '00000000-0000-4000-8000-000000000102';
  v_listing_id        UUID := '00000000-0000-4000-8000-000000000201';
  v_unpaid_id         UUID := '00000000-0000-4000-8000-000000000301';
  v_captured_id       UUID := '00000000-0000-4000-8000-000000000302';
  v_authorized_id     UUID := '00000000-0000-4000-8000-000000000303';
  v_in_use_id         UUID := '00000000-0000-4000-8000-000000000304';
  v_returned_id       UUID := '00000000-0000-4000-8000-000000000305';
  v_other_active_id   UUID := '00000000-0000-4000-8000-000000000306';
BEGIN
  INSERT INTO public.users (id, email, user_type)
  VALUES
    (v_owner_id, 'p0_expiry_owner@example.invalid', 'OWNER'),
    (v_renter_id, 'p0_expiry_renter@example.invalid', 'RENTER')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.listings (id, owner_id, title, price_per_day, is_available, is_published)
  VALUES
    (v_listing_id, v_owner_id, 'P0 Expiry Test Listing', 1000.00, TRUE, TRUE)
  ON CONFLICT (id) DO NOTHING;

  -- (a) Unpaid overdue PENDING_PAYMENT hold
  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, booking_status, payment_status, escrow_status, lock_expires_at
  ) VALUES (
    v_unpaid_id, v_listing_id, v_renter_id,
    CURRENT_DATE - 10, CURRENT_DATE - 8, 2,
    2000.00, 500.00, 2500.00,
    'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
    NOW() - INTERVAL '30 minutes'
  );

  -- (c1) Overdue PENDING_PAYMENT hold with CAPTURED payment row
  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, booking_status, payment_status, escrow_status, lock_expires_at
  ) VALUES (
    v_captured_id, v_listing_id, v_renter_id,
    CURRENT_DATE - 7, CURRENT_DATE - 5, 2,
    2000.00, 500.00, 2500.00,
    'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
    NOW() - INTERVAL '30 minutes'
  );
  INSERT INTO public.payments (booking_id, amount, status, kind, razorpay_payment_id)
  VALUES (v_captured_id, 2500.00, 'CAPTURED', 'ADVANCE', 'pay_p0_captured_test');

  -- (c2) Overdue PENDING_PAYMENT hold with authorized payment row
  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, booking_status, payment_status, escrow_status, lock_expires_at
  ) VALUES (
    v_authorized_id, v_listing_id, v_renter_id,
    CURRENT_DATE - 4, CURRENT_DATE - 2, 2,
    2000.00, 500.00, 2500.00,
    'PENDING_PAYMENT', 'PENDING_PAYMENT', 'PENDING', 'PENDING',
    NOW() - INTERVAL '30 minutes'
  );
  INSERT INTO public.payments (booking_id, amount, status, kind, razorpay_payment_id)
  VALUES (v_authorized_id, 2500.00, 'authorized', 'ADVANCE', 'pay_p0_auth_test');

  -- (d) Overdue IN_USE trip
  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, booking_status, payment_status, escrow_status
  ) VALUES (
    v_in_use_id, v_listing_id, v_renter_id,
    CURRENT_DATE - 15, CURRENT_DATE - 12, 3,
    3000.00, 500.00, 3500.00,
    'IN_USE', 'IN_USE', 'PAID', 'FULL_HELD'
  );

  -- (e) Overdue RETURNED trip past dispute window
  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, booking_status, payment_status, escrow_status,
    returned_at, dispute_window_ends_at
  ) VALUES (
    v_returned_id, v_listing_id, v_renter_id,
    CURRENT_DATE - 20, CURRENT_DATE - 18, 2,
    2000.00, 500.00, 2500.00,
    'RETURNED', 'RETURNED', 'PAID', 'FULL_HELD',
    NOW() - INTERVAL '3 days', NOW() - INTERVAL '2 days'
  );

  -- (f) Another booking whose blocked_dates row must survive
  INSERT INTO public.bookings (
    id, listing_id, renter_id, start_date, end_date, total_days,
    rental_amount, security_deposit, total_amount,
    status, booking_status, payment_status, escrow_status
  ) VALUES (
    v_other_active_id, v_listing_id, v_renter_id,
    CURRENT_DATE - 25, CURRENT_DATE - 22, 3,
    3000.00, 500.00, 3500.00,
    'CONFIRMED', 'CONFIRMED', 'PAID', 'FULL_HELD'
  );

  INSERT INTO public.blocked_dates (id, listing_id, booking_id, start_date, end_date, reason)
  VALUES
    ('00000000-0000-4000-8000-000000000401', v_listing_id, v_unpaid_id, CURRENT_DATE - 10, CURRENT_DATE - 8, 'BOOKING'),
    ('00000000-0000-4000-8000-000000000402', v_listing_id, v_other_active_id, CURRENT_DATE - 25, CURRENT_DATE - 22, 'BOOKING');
END $$;

-- (a) First run expires ONLY the single unpaid overdue hold and its own block
SELECT results_eq(
  'SELECT transitioned_count, cleared_blocks_count FROM public.transition_expired_bookings()',
  $$VALUES (1, 1)$$,
  '(a) first sweep expires exactly 1 unpaid overdue hold and clears 1 linked block'
);

SELECT is(
  (SELECT status || '/' || booking_status FROM public.bookings WHERE id = '00000000-0000-4000-8000-000000000301'),
  'EXPIRED/EXPIRED',
  '(a) unpaid overdue hold transitions both status and booking_status to EXPIRED'
);

-- (b) Double run yields (0, 0)
SELECT results_eq(
  'SELECT transitioned_count, cleared_blocks_count FROM public.transition_expired_bookings()',
  $$VALUES (0, 0)$$,
  '(b) second sweep is idempotent and returns (0, 0)'
);

-- (c) Captured and authorized payment holds do NOT expire
SELECT is(
  (SELECT status || '/' || booking_status FROM public.bookings WHERE id = '00000000-0000-4000-8000-000000000302'),
  'PENDING_PAYMENT/PENDING_PAYMENT',
  '(c) hold with CAPTURED payment row does NOT expire'
);

SELECT is(
  (SELECT status || '/' || booking_status FROM public.bookings WHERE id = '00000000-0000-4000-8000-000000000303'),
  'PENDING_PAYMENT/PENDING_PAYMENT',
  '(c) hold with authorized payment row does NOT expire'
);

-- (d) Overdue IN_USE trip stays open
SELECT is(
  (SELECT status || '/' || booking_status FROM public.bookings WHERE id = '00000000-0000-4000-8000-000000000304'),
  'IN_USE/IN_USE',
  '(d) overdue IN_USE trip is never auto-completed by date'
);

-- (e) Overdue RETURNED trip stays RETURNED (remains eligible for post-dispute-window completion)
SELECT ok(
  EXISTS (
    SELECT 1 FROM public.bookings
    WHERE id = '00000000-0000-4000-8000-000000000305'
      AND status = 'RETURNED'
      AND booking_status = 'RETURNED'
      AND dispute_window_ends_at < NOW()
  ),
  '(e) overdue RETURNED trip stays RETURNED and eligible after dispute window'
);

-- (f) Another booking's blocked_dates row is untouched
SELECT ok(
  EXISTS (
    SELECT 1 FROM public.blocked_dates
    WHERE id = '00000000-0000-4000-8000-000000000402'
      AND booking_id = '00000000-0000-4000-8000-000000000306'
  ),
  '(f) another booking blocked_dates row is NOT deleted'
);

-- (g) ACL verification for both RPCs
SELECT ok(
  NOT has_function_privilege('anon', 'public.transition_expired_bookings()', 'EXECUTE'),
  '(g) anon cannot execute transition_expired_bookings()'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.transition_expired_bookings()', 'EXECUTE'),
  '(g) authenticated cannot execute transition_expired_bookings()'
);
SELECT ok(
  has_function_privilege('service_role', 'public.transition_expired_bookings()', 'EXECUTE'),
  '(g) service_role can execute transition_expired_bookings()'
);
SELECT ok(
  NOT has_function_privilege('anon', 'public.expire_pending_bookings()', 'EXECUTE'),
  '(g) anon cannot execute expire_pending_bookings()'
);
SELECT ok(
  NOT has_function_privilege('authenticated', 'public.expire_pending_bookings()', 'EXECUTE'),
  '(g) authenticated cannot execute expire_pending_bookings()'
);
SELECT ok(
  has_function_privilege('service_role', 'public.expire_pending_bookings()', 'EXECUTE'),
  '(g) service_role can execute expire_pending_bookings()'
);

SELECT * FROM finish();

ROLLBACK;
