'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

import { createClient } from '@supabase/supabase-js';

function getSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('Supabase admin configuration missing');
  }
  return createClient(url, serviceKey);
}

async function getAuthToken() {
  const cookieStore = await cookies();
  return cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
}

export async function updateAutoApproveAction(enabled: boolean) {
  try {
    const token = await getAuthToken();
    if (!token) {
      return { error: 'SESSION_EXPIRED', message: 'Your session has expired. Please sign in again.' };
    }

    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return { error: 'SESSION_EXPIRED', message: 'Your session has expired. Please sign in again.' };
    }

    const autoApprove = Boolean(enabled);
    const supabase = getSupabaseServerClient(token);

    // Primary: Upsert user settings without non-existent columns (updated_at does not exist in user_settings)
    let { error } = await supabase
      .from('user_settings')
      .upsert(
        {
          user_id: claims.sub,
          auto_approve_bookings: autoApprove,
        },
        { onConflict: 'user_id' }
      );

    // Fallback: If user-scoped client encountered RLS issues, use server service role key
    if (error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      console.warn('[updateAutoApproveAction] User-scoped upsert failed, falling back to admin client:', error.message || error);
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('user_settings')
          .upsert(
            {
              user_id: claims.sub,
              auto_approve_bookings: autoApprove,
            },
            { onConflict: 'user_id' }
          );
        error = adminRes.error;
      } catch (fallbackErr: any) {
        console.error('[updateAutoApproveAction] Fallback admin client failed:', fallbackErr?.message || fallbackErr);
      }
    }

    if (error) {
      console.error('[updateAutoApproveAction] Supabase error:', error);
      return { error: 'UPDATE_FAILED', message: 'Failed to update instant booking preference. Retry available.' };
    }

    revalidatePath('/owner');
    revalidatePath('/owner/listings');
    revalidatePath('/dashboard');
    return { success: true, autoApprove };
  } catch (err: any) {
    console.error('[updateAutoApproveAction] unexpected error:', err?.message || err);
    return { error: 'UPDATE_FAILED', message: 'Failed to update instant booking preference. Retry available.' };
  }
}
