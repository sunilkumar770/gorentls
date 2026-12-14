import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { resolveServerAuthSession } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { validateUpiId } from '@/lib/kyc/validation';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const upiPayloadSchema = z.object({
  upi_id: z.string().trim().min(3, 'UPI ID is required').max(320),
  holder_name: z.string().trim().max(120).optional().nullable(),
});

/**
 * POST /api/owner/payout-methods/upi
 * Server-verified endpoint allowing approved owners (or admins) to link/update
 * their primary UPI payout method cleanly without browser-side RLS failures.
 */
export async function POST(req: NextRequest) {
  try {
    const session = await resolveServerAuthSession();
    if (!session || !session.userId) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: please sign in again.' },
        { status: 401 }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = upiPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid UPI payload' },
        { status: 400 }
      );
    }

    const cleanUpi = parsed.data.upi_id.trim();
    if (!validateUpiId(cleanUpi)) {
      return NextResponse.json(
        { success: false, error: 'Invalid UPI ID format (example: yourstore@okaxis).' },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdminClient();
    const userId = session.userId;

    const { data: dbUser, error: userErr } = await admin
      .from('users')
      .select('id, user_type, full_name, is_active')
      .eq('id', userId)
      .maybeSingle();

    if (userErr || !dbUser || dbUser.is_active !== true) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: active owner account required.' },
        { status: 403 }
      );
    }

    const normalizedRole = String(dbUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    if (!['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(normalizedRole)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: owner role required.' },
        { status: 403 }
      );
    }

    const [{ data: kycApp }, { data: userProfile }] = await Promise.all([
      admin
        .from('owner_kyc_applications')
        .select('id, status')
        .eq('user_id', userId)
        .maybeSingle(),
      admin
        .from('user_profiles')
        .select('user_id, kyc_status')
        .eq('user_id', userId)
        .maybeSingle(),
    ]);

    const isKycApproved =
      kycApp?.status === 'APPROVED' ||
      userProfile?.kyc_status === 'APPROVED' ||
      normalizedRole === 'ADMIN' ||
      normalizedRole === 'SUPER_ADMIN';

    if (!isKycApproved) {
      return NextResponse.json(
        { success: false, error: 'Store KYC approval is required before managing live payouts.' },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const holderName = parsed.data.holder_name?.trim() || dbUser.full_name || 'GoRentls Partner';

    const { error: upsertErr } = await admin
      .from('payout_methods')
      .upsert(
        {
          user_id: userId,
          type: 'upi',
          upi_id: cleanUpi,
          is_primary: true,
          holder_name: holderName,
          verified_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

    if (upsertErr) {
      console.error('[POST /api/owner/payout-methods/upi] Failed to upsert payout_methods:', upsertErr);
      return NextResponse.json(
        { success: false, error: 'Failed to save UPI payout method. Please try again.' },
        { status: 500 }
      );
    }

    const { error: onboardingErr } = await admin
      .from('store_onboarding_profiles')
      .update({
        payment_status: 'PAYMENT_ENABLED',
        updated_at: nowIso,
      })
      .eq('owner_user_id', userId);

    if (onboardingErr) {
      console.warn('[POST /api/owner/payout-methods/upi] Failed to sync store_onboarding_profiles:', onboardingErr.message);
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/payouts');
    revalidatePath('/owner');
    revalidatePath('/owner/payouts');

    return NextResponse.json({
      success: true,
      upi_id: cleanUpi,
      holder_name: holderName,
      verified_at: nowIso,
    });
  } catch (err: any) {
    console.error('[POST /api/owner/payout-methods/upi] Unexpected error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Failed to save UPI payout method.' },
      { status: 500 }
    );
  }
}
