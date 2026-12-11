-- Fix public.listings.status default mismatch:
-- Schema CHECK constraint enforces lowercase ('draft', 'active', 'archived', 'deleted'),
-- whereas table creation previously left DEFAULT 'ACTIVE'.
ALTER TABLE public.listings
  ALTER COLUMN status SET DEFAULT 'draft';
