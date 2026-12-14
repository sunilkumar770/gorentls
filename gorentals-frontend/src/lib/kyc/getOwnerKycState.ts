// src/lib/kyc/getOwnerKycState.ts
// Server helper to resolve an owner's complete KYC lifecycle state across database tables.

import { getSupabaseAdminClient } from '@/lib/supabase-admin';
import type { KycLifecycleState } from '@/constants/kyc-dashboard';

export interface OwnerKycStateResult {
  state: KycLifecycleState;
  currentStep: number;
  submittedAt: string | null;
  reviewedAt: string | null;
  adminNote: string | null;
  hasUpi: boolean;
  hasVerifiedPayout?: boolean;
  payoutType?: 'upi' | 'bank' | null;
  payoutLabel?: string | null;
  payoutUpiId?: string | null;
  storeName?: string | null;
  videoCallScheduledAt?: string | null;
  videoCallLink?: string | null;
}

export interface RawKycSourceData {
  app?: {
    status?: string | null;
    store_name?: string | null;
    submitted_at?: string | null;
    created_at?: string | null;
    reviewed_at?: string | null;
    admin_notes?: string | null;
    rejection_reason?: string | null;
    video_call_scheduled_at?: string | null;
    video_call_link?: string | null;
  } | null;
  draft?: {
    current_step?: number | null;
    step_data?: any;
  } | null;
  payoutMethod?: {
    upi_id?: string | null;
    verified_at?: string | null;
    razorpay_fund_account_id?: string | null;
  } | null;
  payoutAccount?: {
    fund_account_id?: string | null;
    bank_account_number_masked?: string | null;
    ifsc?: string | null;
    status?: string | null;
  } | null;
  profileKycStatus?: string | null;
  storeProfile?: {
    onboarding_status?: string | null;
    store_display_name?: string | null;
    payment_status?: string | null;
    created_at?: string | null;
    updated_at?: string | null;
  } | null;
}

/**
 * Pure deterministic state mapper for KYC lifecycle.
 * Tested extensively against all edge cases.
 */
export function resolveOwnerKycStateFromData(data: RawKycSourceData): OwnerKycStateResult {
  const { app, draft, payoutMethod, payoutAccount, profileKycStatus, storeProfile } = data;

  const trimmedUpi = payoutMethod?.upi_id?.trim() || '';
  const hasBankRecord = Boolean(
    payoutAccount?.fund_account_id?.trim() || payoutAccount?.bank_account_number_masked?.trim()
  );
  const hasVerifiedBank =
    payoutAccount?.status === 'VERIFIED' && hasBankRecord;
  const hasVerifiedUpi = Boolean(
    payoutMethod?.verified_at || payoutMethod?.razorpay_fund_account_id
  );
  const hasVerifiedPayout = hasVerifiedBank || hasVerifiedUpi;

  const hasUpi = Boolean(trimmedUpi) || Boolean(payoutAccount?.fund_account_id?.trim());
  const payoutType: 'upi' | 'bank' | null = hasVerifiedBank
    ? 'bank'
    : trimmedUpi
      ? 'upi'
      : hasBankRecord
        ? 'bank'
        : null;
  const payoutLabel =
    payoutType === 'bank'
      ? `Bank ${payoutAccount?.bank_account_number_masked || 'Linked'}`
      : trimmedUpi || null;
  const payoutUpiId = trimmedUpi || (payoutAccount?.fund_account_id?.trim() ? payoutLabel : null);

  const storeName =
    storeProfile?.store_display_name?.trim() ||
    app?.store_name?.trim() ||
    (typeof draft?.step_data?.store?.storeName === 'string'
      ? draft.step_data.store.storeName.trim()
      : '') ||
    null;

  const videoCallScheduledAt = app?.video_call_scheduled_at || null;
  const videoCallLink = app?.video_call_link || null;

  // 1. Check if application has an authoritative review or submission status
  const rawStatus = (app?.status || '').toUpperCase().trim();
  const storeStatus = (storeProfile?.onboarding_status || '').toUpperCase().trim();

  let state: KycLifecycleState = 'not_started';
  let adminNote: string | null = null;
  const submittedAt: string | null =
    app?.submitted_at || app?.created_at || storeProfile?.created_at || null;
  const reviewedAt: string | null = app?.reviewed_at || null;
  let currentStep = draft?.current_step ?? 0;

  if (rawStatus === 'APPROVED' || (profileKycStatus || '').toUpperCase() === 'APPROVED' || storeStatus === 'APPROVED') {
    state = 'approved';
  } else if (rawStatus === 'REJECTED' || storeStatus === 'REJECTED') {
    state = 'rejected';
    adminNote = app?.rejection_reason || app?.admin_notes || null;
  } else if (rawStatus === 'CHANGES_REQUESTED' || storeStatus === 'CHANGES_REQUESTED') {
    state = 'changes_requested';
    adminNote = app?.admin_notes || app?.rejection_reason || null;
  } else if (
    rawStatus === 'SUBMITTED' ||
    rawStatus === 'VIDEO_CALL_SCHEDULED' ||
    storeStatus === 'KYC_SUBMITTED'
  ) {
    state = 'submitted';
    // ensure current step reflects completion
    currentStep = 3;
  } else if (draft && (currentStep > 0 || (draft.step_data && Object.keys(draft.step_data).length > 0))) {
    state = 'draft';
  } else {
    state = 'not_started';
    currentStep = 0;
  }

  return {
    state,
    currentStep,
    submittedAt,
    reviewedAt,
    adminNote,
    hasUpi,
    hasVerifiedPayout,
    payoutType,
    payoutLabel,
    payoutUpiId,
    storeName,
    videoCallScheduledAt,
    videoCallLink,
  };
}

/**
 * Server-side helper to query Supabase tables and compute the authoritative KYC state.
 * Gracefully degrades if user is unauthenticated or tables are temporarily unreachable.
 */
export async function getOwnerKycState(userId: string): Promise<OwnerKycStateResult> {
  if (!userId) {
    return {
      state: 'not_started',
      currentStep: 0,
      submittedAt: null,
      reviewedAt: null,
      adminNote: null,
      hasUpi: false,
      hasVerifiedPayout: false,
      payoutType: null,
      payoutLabel: null,
      storeName: null,
      videoCallScheduledAt: null,
      videoCallLink: null,
    };
  }

  try {
    const admin = getSupabaseAdminClient();

    const [appRes, draftRes, payoutRes, payoutAccountRes, profileRes, storeRes] = await Promise.all([
      admin
        .from('owner_kyc_applications')
        .select('status, store_name, submitted_at, created_at, reviewed_at, admin_notes, rejection_reason, video_call_scheduled_at, video_call_link')
        .eq('user_id', userId)
        .maybeSingle(),
      admin
        .from('kyc_drafts')
        .select('current_step, step_data')
        .eq('user_id', userId)
        .maybeSingle(),
      admin
        .from('payout_methods')
        .select('upi_id, is_primary, verified_at, razorpay_fund_account_id')
        .eq('user_id', userId)
        .maybeSingle(),
      admin
        .from('owner_payout_accounts')
        .select('fund_account_id, bank_account_number_masked, ifsc, status')
        .eq('owner_id', userId)
        .maybeSingle(),
      admin
        .from('user_profiles')
        .select('kyc_status')
        .eq('user_id', userId)
        .maybeSingle(),
      admin
        .from('store_onboarding_profiles')
        .select('onboarding_status, store_display_name, payment_status, created_at, updated_at')
        .eq('owner_user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    return resolveOwnerKycStateFromData({
      app: appRes.data,
      draft: draftRes.data,
      payoutMethod: payoutRes.data,
      payoutAccount: payoutAccountRes.data,
      profileKycStatus: profileRes.data?.kyc_status,
      storeProfile: storeRes.data,
    });
  } catch (error) {
    console.error(`[getOwnerKycState] Error resolving state for user ${userId}:`, error);
    // Non-blocking fallback to not_started
    return {
      state: 'not_started',
      currentStep: 0,
      submittedAt: null,
      reviewedAt: null,
      adminNote: null,
      hasUpi: false,
    };
  }
}
