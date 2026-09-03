'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { verifyAndParseToken } from '@/utils/jwt';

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

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // Verify listing ownership
    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listingErr || !listing) {
      return { error: 'Listing not found' };
    }

    if (listing.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to block dates on this listing.' };
    }
    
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
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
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

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    // Verify listing ownership
    const { data: listing, error: listingErr } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listingErr || !listing) {
      return { error: 'Listing not found' };
    }

    if (listing.owner_id !== claims.sub && claims.role !== 'ADMIN' && claims.role !== 'SUPER_ADMIN') {
      return { error: 'FORBIDDEN', message: 'You are not authorized to unblock dates on this listing.' };
    }
    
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
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
    return { success: true };
  } catch (err) {
    console.error('[unblockDatesAction] unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Failed to unblock dates' };
  }
}

