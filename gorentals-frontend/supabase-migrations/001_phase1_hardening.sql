-- =====================================================
-- PHASE 1: PRODUCTION HARDENING MIGRATION
-- Run this in your Supabase SQL Editor
-- =====================================================

-- 1. ENABLE REQUIRED EXTENSION FOR EXCLUSION CONSTRAINTS
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. ADD EXCLUSION CONSTRAINT TO PREVENT DOUBLE BOOKINGS
-- First, identify any existing overlaps (optional review step)
/*
SELECT b1.id as booking1, b2.id as booking2, 
       b1.start_date, b1.end_date, b2.start_date, b2.end_date
FROM bookings b1
JOIN bookings b2 ON b1.listing_id = b2.listing_id 
  AND b1.id < b2.id
  AND b1.start_date <= b2.end_date 
  AND b1.end_date >= b2.start_date
WHERE b1.status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED')
  AND b2.status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED');
*/

-- Drop existing constraint if present (for re-runs)
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS no_double_booking;

-- Add exclusion constraint preventing overlapping date ranges per listing
-- Only applies to active bookings (excludes cancelled/rejected/expired)
ALTER TABLE bookings 
ADD CONSTRAINT no_double_booking 
EXCLUDE USING GIST (
  listing_id WITH =,
  tsrange(start_date::timestamp, end_date::timestamp, '[]') WITH &&
) 
WHERE (status NOT IN ('CANCELLED', 'REJECTED', 'EXPIRED'));

-- 3. CREATE IDEMPOTENCY TRACKING TABLE
CREATE TABLE IF NOT EXISTS processed_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ DEFAULT NOW(),
  payload JSONB,
  result TEXT -- success/failure/rejected
);

CREATE INDEX IF NOT EXISTS idx_processed_events_type 
ON processed_events(event_type, processed_at DESC);

-- 4. CREATE APPEND-ONLY FINANCIAL LEDGER
CREATE TABLE IF NOT EXISTS financial_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id),
  transaction_type TEXT NOT NULL, -- CHARGE, REFUND, PAYOUT, FEE, ADJUSTMENT
  amount NUMERIC(10,2) NOT NULL,
  currency TEXT DEFAULT 'INR',
  payment_provider TEXT, -- RAZORPAY, STRIPE, etc.
  provider_transaction_id TEXT,
  provider_order_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING, SUCCESS, FAILED, REVERSED
  metadata JSONB DEFAULT '{}',
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_financial_transactions_booking 
ON financial_transactions(booking_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_financial_transactions_provider 
ON financial_transactions(provider_transaction_id) 
WHERE provider_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_financial_transactions_idempotency 
ON financial_transactions(idempotency_key) 
WHERE idempotency_key IS NOT NULL;

-- 5. CREATE INVENTORY HOLDS TABLE (Temporary reservations during checkout)
CREATE TABLE IF NOT EXISTS inventory_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id),
  user_id UUID NOT NULL REFERENCES users(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE', -- ACTIVE, EXPIRED, CONVERTED, RELEASED
  booking_id UUID REFERENCES bookings(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inventory_holds_expires 
ON inventory_holds(expires_at, status) 
WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_inventory_holds_listing_dates 
ON inventory_holds(listing_id, start_date, end_date) 
WHERE status = 'ACTIVE';

-- 6. ADD STATE MACHINE TRIGGER FOR BOOKINGS
CREATE OR REPLACE FUNCTION enforce_booking_state_transition()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    CASE OLD.status
      WHEN 'PENDING_PAYMENT' THEN
        IF NEW.status NOT IN ('CONFIRMED', 'CANCELLED', 'EXPIRED') THEN
          RAISE EXCEPTION 'Invalid transition from PENDING_PAYMENT to %', NEW.status;
        END IF;
      
      WHEN 'CONFIRMED' THEN
        IF NEW.status NOT IN ('IN_USE', 'CANCELLED', 'COMPLETED', 'DISPUTED') THEN
          RAISE EXCEPTION 'Invalid transition from CONFIRMED to %', NEW.status;
        END IF;
      
      WHEN 'IN_USE' THEN
        IF NEW.status NOT IN ('COMPLETED', 'DISPUTED') THEN
          RAISE EXCEPTION 'Invalid transition from IN_USE to %', NEW.status;
        END IF;
      
      WHEN 'DISPUTED' THEN
        IF NEW.status NOT IN ('RESOLVED', 'REFUNDED', 'COMPLETED') THEN
          RAISE EXCEPTION 'Invalid transition from DISPUTED to %', NEW.status;
        END IF;
      
      WHEN 'COMPLETED', 'CANCELLED', 'REJECTED', 'REFUNDED', 'RESOLVED' THEN
        IF NEW.status IS DISTINCT FROM OLD.status THEN
          RAISE EXCEPTION 'Cannot transition from terminal state % to %', OLD.status, NEW.status;
        END IF;
      
      ELSE
        NULL; -- Forward compatible for unrecognized states
    END CASE;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_enforce_booking_states ON bookings;

CREATE TRIGGER trg_enforce_booking_states
BEFORE UPDATE ON bookings
FOR EACH ROW
EXECUTE FUNCTION enforce_booking_state_transition();

-- 7. ADD DATA INTEGRITY CHECK CONSTRAINTS
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS chk_booking_dates_logical;
ALTER TABLE bookings ADD CONSTRAINT chk_booking_dates_logical 
CHECK (end_date >= start_date);

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS chk_amounts_non_negative;
ALTER TABLE bookings ADD CONSTRAINT chk_amounts_non_negative 
CHECK (
  rental_amount >= 0 AND 
  security_deposit >= 0 AND 
  total_amount >= 0 AND
  platform_fee >= 0 AND
  gst_amount >= 0
);

ALTER TABLE bookings DROP CONSTRAINT IF EXISTS chk_booking_status_valid;
ALTER TABLE bookings ADD CONSTRAINT chk_booking_status_valid 
CHECK (status IN (
  'PENDING_PAYMENT', 'CONFIRMED', 'IN_USE', 'COMPLETED', 
  'CANCELLED', 'REJECTED', 'EXPIRED', 'DISPUTED', 
  'REFUNDED', 'RESOLVED'
));

-- 8. CREATE ATOMIC PAYMENT CONFIRMATION RPC
CREATE OR REPLACE FUNCTION confirm_payment_atomic(
  p_booking_id UUID,
  p_payment_id TEXT,
  p_order_id TEXT,
  p_amount NUMERIC,
  p_payment_kind TEXT,
  p_idempotency_key TEXT
)
RETURNS JSON AS $$
DECLARE
  v_booking RECORD;
  v_existing_payment RECORD;
  v_escrow_status TEXT;
  v_payment_status TEXT;
  v_new_status TEXT;
  v_result JSON;
BEGIN
  -- Check idempotency first
  SELECT * INTO v_existing_payment
  FROM financial_transactions
  WHERE idempotency_key = p_idempotency_key;
  
  IF v_existing_payment IS NOT NULL THEN
    RETURN json_build_object(
      'success', true,
      'message', 'Already processed',
      'transaction_id', v_existing_payment.id,
      'status', v_existing_payment.status
    );
  END IF;
  
  -- Fetch booking with row lock
  SELECT * INTO v_booking
  FROM bookings
  WHERE id = p_booking_id
  FOR UPDATE;
  
  IF v_booking IS NULL THEN
    RETURN json_build_object('success', false, 'error', 'Booking not found');
  END IF;
  
  -- Validate amount matches booking
  IF p_payment_kind = 'ADVANCE' AND p_amount != v_booking.advance_amount THEN
    RETURN json_build_object('success', false, 'error', 'Amount mismatch for ADVANCE');
  ELSIF p_payment_kind = 'FINAL' AND p_amount != v_booking.remaining_amount THEN
    RETURN json_build_object('success', false, 'error', 'Amount mismatch for FINAL');
  ELSIF p_payment_kind = 'SECURITY_DEPOSIT' AND p_amount != v_booking.security_deposit THEN
    RETURN json_build_object('success', false, 'error', 'Amount mismatch for SECURITY_DEPOSIT');
  END IF;
  
  -- Determine new statuses based on payment kind
  IF p_payment_kind = 'ADVANCE' THEN
    v_escrow_status := 'ADVANCE_HELD';
    v_payment_status := 'PARTIALLY_PAID';
    v_new_status := 'CONFIRMED';
  ELSIF p_payment_kind = 'FINAL' THEN
    v_escrow_status := 'FULL_HELD';
    v_payment_status := 'PAID';
    v_new_status := 'IN_USE';
  ELSE
    v_escrow_status := v_booking.escrow_status;
    v_payment_status := v_booking.payment_status;
    v_new_status := v_booking.status;
  END IF;
  
  -- Insert ledger entry (append-only)
  INSERT INTO financial_transactions (
    booking_id, transaction_type, amount, currency,
    payment_provider, provider_transaction_id, provider_order_id,
    status, idempotency_key, metadata, processed_at
  ) VALUES (
    p_booking_id, 'CHARGE', p_amount, 'INR',
    'RAZORPAY', p_payment_id, p_order_id,
    'SUCCESS', p_idempotency_key,
    json_build_object('payment_kind', p_payment_kind),
    NOW()
  );
  
  -- Update booking atomically
  UPDATE bookings SET
    escrow_status = v_escrow_status,
    payment_status = v_payment_status,
    status = v_new_status,
    razorpay_payment_id = p_payment_id,
    razorpay_order_id = p_order_id,
    updated_at = NOW()
  WHERE id = p_booking_id;
  
  v_result := json_build_object(
    'success', true,
    'message', 'Payment confirmed',
    'booking_status', v_new_status,
    'escrow_status', v_escrow_status
  );
  
  RETURN v_result;
END;
$$ LANGUAGE plpgsql;

-- 9. CREATE CRON JOB FUNCTION: CLEANUP EXPIRED HOLDS
CREATE OR REPLACE FUNCTION cleanup_expired_holds()
RETURNS INTEGER AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE inventory_holds
  SET status = 'EXPIRED'
  WHERE status = 'ACTIVE' 
    AND expires_at < NOW();
  
  GET DIAGNOSTICS v_count = ROW_COUNT;
  
  DELETE FROM blocked_dates
  WHERE reason = 'HOLD'
    AND EXISTS (
      SELECT 1 FROM inventory_holds ih
      WHERE ih.id = blocked_dates.hold_id
        AND ih.status = 'EXPIRED'
    );
  
  RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- 10. CREATE CRON JOB FUNCTION: CLEANUP EXPIRED PENDING BOOKINGS
CREATE OR REPLACE FUNCTION cleanup_expired_pending_bookings()
RETURNS INTEGER AS $$
DECLARE
  v_count INTEGER;
BEGIN
  UPDATE bookings
  SET status = 'EXPIRED'
  WHERE status = 'PENDING_PAYMENT'
    AND created_at < NOW() - INTERVAL '15 minutes';
  
  GET DIAGNOSTICS v_count = ROW_COUNT;
  
  DELETE FROM blocked_dates
  WHERE reason = 'BOOKING'
    AND EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.id = blocked_dates.booking_id
        AND b.status = 'EXPIRED'
    );
  
  RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- 11. DOCUMENTATION COMMENTS
COMMENT ON TABLE processed_events IS 'Idempotency tracking for webhooks and external events';
COMMENT ON TABLE financial_transactions IS 'Append-only ledger for all money movements';
COMMENT ON TABLE inventory_holds IS 'Temporary holds on inventory during checkout (TTL 10 min)';
COMMENT ON FUNCTION enforce_booking_state_transition() IS 'Prevents invalid booking status transitions';
COMMENT ON FUNCTION confirm_payment_atomic() IS 'Atomic payment confirmation with idempotency';
COMMENT ON FUNCTION cleanup_expired_holds() IS 'Cron job: expire old inventory holds';
COMMENT ON FUNCTION cleanup_expired_pending_bookings() IS 'Cron job: expire unpaid pending bookings';

-- =====================================================
-- MIGRATION COMPLETE
-- Next steps:
-- 1. Set up Supabase Cron to run cleanup functions every 5 minutes
-- 2. Update application code to use new RPC functions
-- 3. Add idempotency keys to all payment operations
-- =====================================================
