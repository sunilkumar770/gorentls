DO $$
DECLARE
  v_user_id UUID;
BEGIN
  SELECT id INTO v_user_id FROM public.users LIMIT 1;
  IF v_user_id IS NOT NULL THEN
    INSERT INTO public.listings (title, description, price_per_day, location, category, images, is_published, is_available, owner_id)
    VALUES 
      ('DSLR Camera Kit', 'Professional Canon EOS R5 with lenses', 2500, 'Hyderabad', 'Electronics', '["https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=800"]'::jsonb, true, true, v_user_id),
      ('Mountain Bike', 'Trek X-Caliber 29er, perfect for trails', 800, 'Mancherial', 'Vehicles', '["https://images.unsplash.com/photo-1532298229144-0ec0c57515c7?w=800"]'::jsonb, true, true, v_user_id),
      ('Camping Tent', '4-person Coleman tent, waterproof', 600, 'Hyderabad', 'Outdoors', '["https://images.unsplash.com/photo-1504280390367-361c6d9f38f4?w=800"]'::jsonb, true, true, v_user_id)
    ON CONFLICT DO NOTHING;
  END IF;
END $$;

