-- Migration: Fix notify_booking_event trigger to resolve owner_id from listings
-- Version: 20261108000002
-- Description:
--   public.bookings table has listing_id and renter_id, but not owner_id.
--   Resolve owner_id via public.listings to prevent column reference errors on COMPLETED status.

CREATE OR REPLACE FUNCTION public.notify_booking_event()
RETURNS TRIGGER 
LANGUAGE plpgsql 
SECURITY DEFINER 
SET search_path = public, pg_temp
AS $$
DECLARE
  v_owner_id UUID;
BEGIN
  -- Resolve owner_id from listings
  SELECT owner_id INTO v_owner_id FROM public.listings WHERE id = NEW.listing_id;

  -- Notify renter when booking is CONFIRMED
  IF NEW.status = 'CONFIRMED' AND (OLD.status IN ('PENDING', 'PENDING_PAYMENT') OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.renter_id, 'BOOKING_CONFIRMED',
      'Booking Confirmed!',
      'Your booking for item (ID: ' || NEW.listing_id || ') has been confirmed.');

    -- Also notify owner if owner exists
    IF v_owner_id IS NOT NULL THEN
      INSERT INTO public.notifications(user_id, type, title, message)
      VALUES (v_owner_id, 'NEW_BOOKING',
        'New Booking Received',
        'You have a new confirmed booking for item (ID: ' || NEW.listing_id || ').');
    END IF;
  END IF;

  -- Notify renter on CANCELLED
  IF NEW.status = 'CANCELLED' AND (OLD.status != 'CANCELLED' OR OLD.status IS NULL) THEN
    INSERT INTO public.notifications(user_id, type, title, message)
    VALUES (NEW.renter_id, 'BOOKING_CANCELLED',
      'Booking Cancelled',
      'Your booking for item (ID: ' || NEW.listing_id || ') has been cancelled.');
  END IF;

  -- Notify owner on completion
  IF NEW.status = 'COMPLETED' AND (OLD.status != 'COMPLETED' OR OLD.status IS NULL) THEN
    IF v_owner_id IS NOT NULL THEN
      IF COALESCE(NEW.payment_model, 'OWNER_COLLECTS') = 'OWNER_COLLECTS' THEN
        INSERT INTO public.notifications(user_id, type, title, message)
        VALUES (v_owner_id, 'RENTAL_COMPLETED',
          'Rental Completed',
          'Your rental is complete and item return verified.');
      ELSE
        INSERT INTO public.notifications(user_id, type, title, message)
        VALUES (v_owner_id, 'PAYOUT_QUEUED',
          'Payout Queued',
          'Your rental is complete. Payout is being processed.');
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;
