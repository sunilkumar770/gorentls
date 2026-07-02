-- Migration: V32__add_listing_deleted_at
-- Author: @sunilkumar770
-- Date: 2026-07-02
-- Description: Add deleted_at column to listings table

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
