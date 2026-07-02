-- Create check_ledger_immutable trigger function to seal ledger entries once the booking is completed and the dispute window is closed
CREATE OR REPLACE FUNCTION public.check_ledger_immutable()
RETURNS TRIGGER AS $$
DECLARE
  v_booking public.bookings;
BEGIN
  -- Fetch corresponding booking state
  SELECT * INTO v_booking FROM public.bookings WHERE id = COALESCE(NEW.booking_id, OLD.booking_id);
  
  IF FOUND THEN
    IF v_booking.status = 'COMPLETED' AND v_booking.dispute_window_ends_at < NOW() THEN
      RAISE EXCEPTION 'Immutable Ledger Violation: Ledger entries for completed booking % (dispute window closed) are sealed and cannot be modified.', v_booking.id;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_seal_immutable_ledger ON public.ledger_transactions;
CREATE TRIGGER trg_seal_immutable_ledger
  BEFORE UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.check_ledger_immutable();
