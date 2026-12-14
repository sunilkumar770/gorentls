'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { getSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

async function resolveSettingsCaller(): Promise<{ userId: string; token: string } | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
  if (token) {
    const claims = await verifyAndParseToken(token);
    if (!claims || !claims.sub || isTokenExpired(claims)) {
      return null;
    }
    return { userId: claims.sub, token };
  }
  try {
    const { resolveServerAuthSession } = await import('@/lib/auth');
    const ssrSession = await resolveServerAuthSession();
    if (ssrSession?.userId) {
      return { userId: ssrSession.userId, token: ssrSession.token || '' };
    }
  } catch {
    // ignore outside request context
  }
  return null;
}

export async function updateAutoApproveAction(enabled: boolean) {
  try {
    const caller = await resolveSettingsCaller();
    if (!caller) {
      return { error: 'SESSION_EXPIRED', message: 'Your session has expired. Please sign in again.' };
    }

    const { userId, token } = caller;
    const autoApprove = Boolean(enabled);

    const adminCheck = getSupabaseAdminClient();
    const { data: userRow, error: userCheckErr } = await adminCheck
      .from('users')
      .select('id, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (userCheckErr || !userRow || userRow.is_active !== true) {
      return {
        error: 'ACCOUNT_INACTIVE',
        message: 'Your account is deactivated or unavailable.',
      };
    }

    if (autoApprove) {
      const [profileRes, appRes, storeRes] = await Promise.all([
        adminCheck.from('user_profiles').select('kyc_status').eq('user_id', userId).maybeSingle(),
        adminCheck
          .from('owner_kyc_applications')
          .select('status')
          .eq('user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        adminCheck
          .from('store_onboarding_profiles')
          .select('onboarding_status')
          .eq('owner_user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const blockedStatuses = new Set(['REJECTED', 'SUSPENDED']);
      if (
        blockedStatuses.has(String(profileRes.data?.kyc_status || '').toUpperCase()) ||
        blockedStatuses.has(String(appRes.data?.status || '').toUpperCase()) ||
        blockedStatuses.has(String(storeRes.data?.onboarding_status || '').toUpperCase())
      ) {
        return {
          error: 'KYC_REJECTED',
          message: 'Store KYC verification is rejected or suspended.',
        };
      }

      const isKycApproved =
        profileRes.data?.kyc_status === 'APPROVED' ||
        appRes.data?.status === 'APPROVED' ||
        storeRes.data?.onboarding_status === 'APPROVED';

      if (!isKycApproved) {
        return {
          error: 'KYC_REQUIRED',
          message: 'Complete Store KYC verification before enabling Instant Booking.',
        };
      }
    }

    const supabase = getSupabaseServerClient(token);

    // Primary: Upsert user settings without non-existent columns (updated_at does not exist in user_settings)
    let { error } = await supabase
      .from('user_settings')
      .upsert(
        {
          user_id: userId,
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
              user_id: userId,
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
