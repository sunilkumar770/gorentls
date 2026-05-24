-- Fix RLS Policy for listing-images bucket to allow anonymous (public) uploads
-- This resolves listing creation image upload errors due to Supabase auth session sync delays.

DROP POLICY IF EXISTS "Allow authenticated insert/update/delete for listing-images" ON storage.objects;
DROP POLICY IF EXISTS "Allow public insert/update/delete for listing-images" ON storage.objects;

CREATE POLICY "Allow public insert/update/delete for listing-images" 
ON storage.objects FOR ALL 
TO public 
USING (bucket_id = 'listing-images') 
WITH CHECK (bucket_id = 'listing-images');
