'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { verifyAndParseToken } from '@/utils/jwt';

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value;
}

export async function updateAutoApproveAction(enabled: boolean) {
  try {
    const token = await getAuthToken();
    if (!token) return { error: 'UNAUTHORIZED' };

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub) return { error: 'UNAUTHORIZED' };

    const supabase = getSupabaseServerClient(token);

    const { error } = await supabase
      .from('user_settings')
      .upsert(
        {
          user_id: claims.sub,
          auto_approve_bookings: enabled,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' }
      );

    if (error) {
      console.error('[updateAutoApproveAction] Supabase error:', error);
      return { error: error.message || 'Failed to update instant booking preference' };
    }

    revalidatePath('/owner');
    return { success: true, autoApprove: enabled };
  } catch (err) {
    console.error('[updateAutoApproveAction] unexpected error:', err);
    return { error: err instanceof Error ? err.message : 'Internal server error' };
  }
}
