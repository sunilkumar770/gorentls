CREATE OR REPLACE FUNCTION public.sync_booking_status_column()
RETURNS TRIGGER AS $$
BEGIN
  IF (TG_OP = 'INSERT') OR (NEW.status IS DISTINCT FROM OLD.status) THEN
    NEW.booking_status := NEW.status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS trg_sync_booking_status_column ON public.bookings;

CREATE TRIGGER trg_sync_booking_status_column
  BEFORE INSERT OR UPDATE ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_booking_status_column();

UPDATE public.bookings
SET booking_status = status
WHERE booking_status IS DISTINCT FROM status;
