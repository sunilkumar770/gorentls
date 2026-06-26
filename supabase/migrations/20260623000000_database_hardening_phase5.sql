-- Hardens sync_booking_status_column function by declaring search_path
CREATE OR REPLACE FUNCTION public.sync_booking_status_column()
RETURNS TRIGGER AS $$
BEGIN
  IF (TG_OP = 'INSERT') OR (NEW.status IS DISTINCT FROM OLD.status) THEN
    NEW.booking_status := NEW.status;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

-- Hardens sync_listing_ratings function by declaring search_path
CREATE OR REPLACE FUNCTION public.sync_listing_ratings()
RETURNS TRIGGER AS $$
DECLARE
    v_total_ratings NUMERIC(12,2);
    v_rating_count INTEGER;
    v_target_listing_id UUID;
BEGIN
    IF (TG_OP = 'INSERT') THEN
        v_target_listing_id := NEW.listing_id;
    ELSIF (TG_OP = 'UPDATE') THEN
        v_target_listing_id := NEW.listing_id;
    ELSIF (TG_OP = 'DELETE') THEN
        v_target_listing_id := OLD.listing_id;
    END IF;

    -- Aggregate reviews
    SELECT COALESCE(SUM(rating), 0), COUNT(id)
    INTO v_total_ratings, v_rating_count
    FROM public.reviews
    WHERE listing_id = v_target_listing_id;

    -- Update listing
    UPDATE public.listings
    SET total_ratings = v_total_ratings,
        rating_count = v_rating_count
    WHERE id = v_target_listing_id;

    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;
