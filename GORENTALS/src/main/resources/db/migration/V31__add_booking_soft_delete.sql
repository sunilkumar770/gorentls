-- Migration: V31__add_booking_soft_delete
-- Author: @sunilkumar770
-- Date: 2026-07-02
-- Description: Add soft delete columns to bookings table

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_bookings_not_deleted ON public.bookings(is_deleted) WHERE is_deleted = FALSE;
