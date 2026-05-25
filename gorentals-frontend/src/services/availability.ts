import { supabase } from '@/lib/supabase';
import { AvailabilityResponse } from '@/types';

export async function getAvailability(listingId: string): Promise<AvailabilityResponse> {
  const [blockedResult, bookingsResult] = await Promise.all([
    supabase
      .from('blocked_dates')
      .select('id, start_date, end_date, reason')
      .eq('listing_id', listingId),
    supabase
      .from('bookings')
      .select('id, start_date, end_date')
      .eq('listing_id', listingId)
      .in('status', ['PENDING_PAYMENT', 'PENDING', 'CONFIRMED', 'IN_USE', 'ACTIVE'])
  ]);

  if (blockedResult.error) throw blockedResult.error;
  if (bookingsResult.error) throw bookingsResult.error;

  const blockedRanges = [
    ...(blockedResult.data || []).map((r: any) => ({
      id: r.id,
      startDate: r.start_date,
      endDate: r.end_date,
      reason: r.reason === 'BOOKING' ? ('BOOKING' as const) : ('MANUAL' as const),
    })),
    ...(bookingsResult.data || []).map((r: any) => ({
      id: r.id,
      startDate: r.start_date,
      endDate: r.end_date,
      reason: 'BOOKING' as const,
    })),
  ];

  return { blockedRanges };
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
