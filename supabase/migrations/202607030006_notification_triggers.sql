-- Auto-create notifications for key booking events via DB trigger
CREATE OR REPLACE FUNCTION public.notify_booking_event()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  -- Notify renter when booking is CONFIRMED
  IF NEW.status = 'CONFIRMED' AND (OLD.status = 'PENDING_PAYMENT' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.renter_id, 'BOOKING_CONFIRMED',
      'Booking Confirmed!',
      'Your booking for item (ID: ' || NEW.listing_id || ') has been confirmed.');

    -- Also notify owner
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.owner_id, 'NEW_BOOKING',
      'New Booking Received',
      'You have a new confirmed booking for item (ID: ' || NEW.listing_id || ').');
  END IF;

  -- Notify renter on CANCELLED
  IF NEW.status = 'CANCELLED' AND (OLD.status != 'CANCELLED' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.renter_id, 'BOOKING_CANCELLED',
      'Booking Cancelled',
      'Your booking for item (ID: ' || NEW.listing_id || ') has been cancelled.');
  END IF;

  -- Notify owner on completion / payout processed
  IF NEW.status = 'COMPLETED' AND (OLD.status != 'COMPLETED' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.owner_id, 'PAYOUT_QUEUED',
      'Payout Queued',
      'Your rental is complete. Payout is being processed.');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_notifications ON public.bookings;
CREATE TRIGGER trg_booking_notifications
  AFTER UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.notify_booking_event();
