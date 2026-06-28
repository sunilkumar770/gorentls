// src/services/availability.ts — SUPABASE DIRECT ACCESS
import { supabase } from '@/lib/supabase';
import { AvailabilityResponse } from '@/types';
import { blockDatesAction, unblockDatesAction } from '@/app/actions/availability';

export async function getAvailability(listingId: string): Promise<AvailabilityResponse> {
  // Query manual blocked dates and active bookings from Supabase
  const { data: blocks, error: blocksError } = await supabase
    .from('blocked_dates')
    .select('id, start_date, end_date, reason')
    .eq('listing_id', listingId);

  if (blocksError) {
    console.error('[getAvailability] Failed to fetch blocked dates:', blocksError);
    throw new Error('Failed to fetch availability');
  }

  // Format dates matching the React interface: BlockedRange[]
  const blockedRanges = (blocks || []).map(b => ({
    id: b.id,
    startDate: b.start_date,
    endDate: b.end_date,
    reason: b.reason as 'BOOKING' | 'MANUAL'
  }));

  return { blockedRanges };
}

export async function blockDates(
  listingId: string,
  startDate: string,
  endDate: string,
): Promise<void> {
  const result = await blockDatesAction(listingId, startDate, endDate);
  if (result.error) {
    throw new Error(result.error);
  }
}

export async function unblockDates(listingId: string, blockId: string): Promise<void> {
  const result = await unblockDatesAction(listingId, blockId);
  if (result.error) {
    throw new Error(result.error);
  }
}

