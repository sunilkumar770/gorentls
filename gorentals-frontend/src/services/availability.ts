import { supabase } from '@/lib/supabase';
import { AvailabilityResponse } from '@/types';

export async function getAvailability(listingId: string): Promise<AvailabilityResponse> {
  const { data, error } = await supabase
    .from('blocked_dates')
    .select('start_date, end_date, reason')
    .eq('listing_id', listingId);

  if (error) throw error;

  return {
    blockedRanges: (data || []).map((r: any) => ({
      startDate: r.start_date,
      endDate: r.end_date,
      reason: r.reason === 'BOOKING' ? 'BOOKING' : 'MANUAL',
    })),
  };
}

export async function blockDates(
  listingId: string,
  startDate: string,
  endDate: string,
): Promise<void> {
  const { error } = await supabase
    .from('blocked_dates')
    .insert({ listing_id: listingId, start_date: startDate, end_date: endDate, reason: 'MANUAL' });
  if (error) throw error;
}

export async function unblockDates(listingId: string, blockId: string): Promise<void> {
  const { error } = await supabase
    .from('blocked_dates')
    .delete()
    .eq('id', blockId)
    .eq('listing_id', listingId);
  if (error) throw error;
}
