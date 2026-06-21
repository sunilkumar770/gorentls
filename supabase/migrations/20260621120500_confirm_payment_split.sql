CREATE OR REPLACE FUNCTION public.confirm_payment_and_booking(
  p_booking_id UUID,
  p_payment_id TEXT,
  p_razorpay_order_id TEXT,
  p_amount NUMERIC,
  p_payment_kind TEXT,
  p_escrow_status public.escrow_status,
  p_payment_status TEXT,
  p_status TEXT,
  p_booking_status TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
BEGIN
  -- Execute everything inside one atomic transaction
  SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'error', 'Booking not found');
  END IF;

  -- Insert payment only if it does not already exist
  IF NOT EXISTS (SELECT 1 FROM public.payments WHERE razorpay_payment_id = p_payment_id) THEN
    INSERT INTO public.payments (booking_id, payment_type, razorpay_order_id, razorpay_payment_id, amount, status, kind, created_at, updated_at)
    VALUES (p_booking_id, 'ONLINE', p_razorpay_order_id, p_payment_id, p_amount, 'CAPTURED', p_payment_kind, now(), now());
  END IF;

  -- Split ledger rows for ADVANCE payments only if ledger entry does not exist
  IF NOT EXISTS (SELECT 1 FROM public.ledger_transactions WHERE reference_id = p_payment_id) THEN
    IF p_payment_kind = 'ADVANCE' AND COALESCE(v_booking.security_deposit, 0) > 0 THEN
      IF (p_amount - v_booking.security_deposit) > 0 THEN
        INSERT INTO public.ledger_transactions (booking_id, account, amount, description, reference_id, created_at)
        VALUES (p_booking_id, 'RENTER_ESCROW', p_amount - v_booking.security_deposit, 'Advance rental payment held in escrow', p_payment_id, now());
      END IF;

      INSERT INTO public.ledger_transactions (booking_id, account, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'SECURITY_DEPOSIT', v_booking.security_deposit, 'Security deposit held', p_payment_id, now());
    ELSE
      INSERT INTO public.ledger_transactions (booking_id, account, amount, description, reference_id, created_at)
      VALUES (p_booking_id, 'RENTER_ESCROW', p_amount, 'Funds held for booking ' || p_booking_id, p_payment_id, now());
    END IF;
  END IF;

  UPDATE public.bookings
  SET 
    escrow_status = p_escrow_status,
    payment_status = p_payment_status,
    status = p_status,
    booking_status = p_booking_status,
    razorpay_payment_id = p_payment_id,
    updated_at = now()
  WHERE id = p_booking_id;

  RETURN jsonb_build_object('success', true, 'booking_id', p_booking_id);
END;
$$;
