-- Migration V23: Allow public insert/update/delete for listing-images (resilient wrapper)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 
        FROM information_schema.tables 
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        EXECUTE 'DROP POLICY IF EXISTS "Allow authenticated insert/update/delete for listing-images" ON storage.objects';
        EXECUTE 'DROP POLICY IF EXISTS "Allow public insert/update/delete for listing-images" ON storage.objects';

        EXECUTE 'CREATE POLICY "Allow public insert/update/delete for listing-images" 
        ON storage.objects FOR ALL 
        TO public 
        USING (bucket_id = ''listing-images'') 
        WITH CHECK (bucket_id = ''listing-images'')';
    END IF;
END $$;

