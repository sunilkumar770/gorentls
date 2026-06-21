-- Migration: Restrict listing-images bucket write/delete policies
-- Description: Ensures only the authenticated owner who uploaded the image or owns the associated listing can insert, update, or delete listing images.

BEGIN;

DROP POLICY IF EXISTS "authenticated_insert_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "authenticated_update_listing_images" ON storage.objects;
DROP POLICY IF EXISTS "authenticated_delete_listing_images" ON storage.objects;

CREATE POLICY "authenticated_insert_listing_images" ON storage.objects
    FOR INSERT
    TO authenticated
    WITH CHECK (
        bucket_id = 'listing-images' 
        AND owner = auth.uid()
    );

CREATE POLICY "authenticated_update_listing_images" ON storage.objects
    FOR UPDATE
    TO authenticated
    USING (
        bucket_id = 'listing-images'
        AND (
            owner = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.listings l
                WHERE l.owner_id = auth.uid()
                AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements_text(l.images) AS img
                    WHERE img LIKE '%' || name
                )
            )
        )
    )
    WITH CHECK (
        bucket_id = 'listing-images'
        AND owner = auth.uid()
    );

CREATE POLICY "authenticated_delete_listing_images" ON storage.objects
    FOR DELETE
    TO authenticated
    USING (
        bucket_id = 'listing-images'
        AND (
            owner = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.listings l
                WHERE l.owner_id = auth.uid()
                AND EXISTS (
                    SELECT 1 FROM jsonb_array_elements_text(l.images) AS img
                    WHERE img LIKE '%' || name
                )
            )
        )
    );

COMMIT;
