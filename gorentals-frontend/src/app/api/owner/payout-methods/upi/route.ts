import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { resolveServerAuthSession } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { validateUpiId } from '@/lib/kyc/validation';
import { setupOwnerKycPayoutAccount } from '@/services/kycPayoutSetup';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const BLOCKED_KYC_STATUSES = new Set(['REJECTED', 'SUSPENDED']);

const upiPayloadSchema = z.object({
  upi_id: z.string().trim().min(3, 'UPI ID is required').max(320),
  holder_name: z.string().trim().max(120).optional().nullable(),
});

/**
 * POST /api/owner/payout-methods/upi
 * Server-verified endpoint allowing approved owners (or admins) to link/update
 * their primary UPI payout method cleanly with fail-closed KYC & RazorpayX verification.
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

    const cleanUpi = parsed.data.upi_id.trim().toLowerCase();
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

    const [{ data: kycApp }, { data: userProfile }, { data: storeProfile }, { data: existingPayout }] =
      await Promise.all([
        admin
          .from('owner_kyc_applications')
          .select('id, status')
          .eq('user_id', userId)
          .maybeSingle(),
        admin
          .from('user_profiles')
          .select('user_id, kyc_status, razorpayx_fund_account_id')
          .eq('user_id', userId)
          .maybeSingle(),
        admin
          .from('store_onboarding_profiles')
          .select('store_id, onboarding_status')
          .eq('owner_user_id', userId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        admin
          .from('payout_methods')
          .select('id, upi_id')
          .eq('user_id', userId)
          .maybeSingle(),
      ]);

    const appStatus = String(kycApp?.status || '').toUpperCase();
    const profileStatus = String(userProfile?.kyc_status || '').toUpperCase();
    const storeStatus = String(storeProfile?.onboarding_status || '').toUpperCase();

    // Fail closed if any KYC/compliance record is explicitly REJECTED or SUSPENDED
    if (
      BLOCKED_KYC_STATUSES.has(appStatus) ||
      BLOCKED_KYC_STATUSES.has(profileStatus) ||
      BLOCKED_KYC_STATUSES.has(storeStatus)
    ) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: store KYC verification is rejected or suspended.' },
        { status: 403 }
      );
    }

    const isKycApproved =
      appStatus === 'APPROVED' ||
      profileStatus === 'APPROVED' ||
      storeStatus === 'APPROVED' ||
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
    const existingUpi = existingPayout?.upi_id ? String(existingPayout.upi_id).trim().toLowerCase() : null;
    const upiChanged = Boolean(existingUpi && existingUpi !== cleanUpi);

    // Clear stale RazorpayX fund account reference on user_profiles before re-provisioning when UPI changes
    if (upiChanged && userProfile?.razorpayx_fund_account_id) {
      const { error: clearErr } = await admin
        .from('user_profiles')
        .update({ razorpayx_fund_account_id: null, updated_at: nowIso })
        .eq('user_id', userId);
      if (clearErr) {
        console.warn('[POST /api/owner/payout-methods/upi] Failed to clear stale fund account ID:', clearErr.message);
      }
    }

    // Persist unverified payout_methods record first; RazorpayX provisioning promotes verified_at & fund_account_id
    const { error: upsertErr } = await admin
      .from('payout_methods')
      .upsert(
        {
          user_id: userId,
          type: 'upi',
          upi_id: cleanUpi,
          is_primary: true,
          holder_name: holderName,
          verified_at: null,
          razorpay_fund_account_id: null,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );

    if (upsertErr) {
      console.error('[POST /api/owner/payout-methods/upi] Failed to upsert payout_methods:', upsertErr);
      return NextResponse.json(
        {
          success: false,
          error: 'Failed to save UPI payout method. Please try again.',
          errorCode: upsertErr.code || 'UPSERT_FAILED',
        },
        { status: 500 }
      );
    }

    const payoutResult = await setupOwnerKycPayoutAccount(userId);
    const isVerified = Boolean(payoutResult.success && payoutResult.fund_account_id);

    if (isVerified) {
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
    }

    revalidatePath('/dashboard');
    revalidatePath('/dashboard/payouts');
    revalidatePath('/owner');
    revalidatePath('/owner/payouts');

    if (!isVerified) {
      return NextResponse.json({
        success: true,
        verified: false,
        upi_id: cleanUpi,
        holder_name: holderName,
        verified_at: null,
        fund_account_id: null,
        message: 'UPI ID saved, pending RazorpayX verification and activation.',
      });
    }

    return NextResponse.json({
      success: true,
      verified: true,
      upi_id: cleanUpi,
      holder_name: holderName,
      verified_at: nowIso,
      fund_account_id: payoutResult.fund_account_id,
      contact_id: payoutResult.contact_id || null,
    });
  } catch (err: any) {
    console.error('[POST /api/owner/payout-methods/upi] Unexpected error:', err?.message || err);
    return NextResponse.json(
      { success: false, error: 'Failed to save UPI payout method.' },
      { status: 500 }
    );
  }
}
