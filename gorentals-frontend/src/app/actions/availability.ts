'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { parseToken } from '@/utils/jwt';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
}

export async function blockDatesAction(
  listingId: string,
  startDate: string,
  endDate: string
) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = parseToken(token);
    if (!claims) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    
    // Insert blocked dates directly into Supabase
    const { data, error } = await supabase
      .from('blocked_dates')
      .insert({
        listing_id: listingId,
        start_date: startDate,
        end_date: endDate,
        reason: 'MANUAL'
      })
      .select()
      .single();

    if (error) {
      console.error('[blockDatesAction] failed:', error);
      return { error: error.message || 'Failed to block dates' };
    }

    revalidatePath(`/listings/${listingId}`);
    return { success: true, data };
  } catch (err) {
    console.error('[blockDatesAction] unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to block dates' };
  }
}

export async function unblockDatesAction(listingId: string, blockId: string) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);
    
    // Delete blocked date directly from Supabase
    const { error } = await supabase
      .from('blocked_dates')
      .delete()
      .eq('id', blockId)
      .eq('listing_id', listingId);

    if (error) {
      console.error('[unblockDatesAction] failed:', error);
      return { error: error.message || 'Failed to unblock dates' };
    }

    revalidatePath(`/listings/${listingId}`);
    return { success: true };
  } catch (err) {
    console.error('[unblockDatesAction] unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to unblock dates' };
  }
}

