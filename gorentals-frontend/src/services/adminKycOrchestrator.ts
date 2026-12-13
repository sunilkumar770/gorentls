// gorentals-frontend/src/services/adminKycOrchestrator.ts
import { getSupabaseAdminClient } from '@/lib/supabase';
import { setupOwnerKycPayoutAccount } from '@/services/kycPayoutSetup';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';

const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid UUID');

export interface KycActor {
  id: string;
  email: string;
}

export interface KycOrchestratorResult {
  success: boolean;
  payoutSetupStatus?: 'READY' | 'DEFERRED' | 'SKIPPED';
  contact_id?: string | null;
  fund_account_id?: string | null;
  error?: string;
}

async function logKycAudit(
  actor: KycActor,
  action: 'APPROVE_KYC' | 'REJECT_KYC' | 'REQUEST_CHANGES_KYC',
  entityType: 'USER' | 'STORE',
  entityId: string,
  description: string
) {
  const supabaseAdmin = getSupabaseAdminClient();
  const { error } = await supabaseAdmin.from('admin_audit_logs').insert({
    admin_user_id: actor.id,
    admin_email: actor.email || 'admin@gorentls.com',
    action,
    entity_type: entityType,
    entity_id: entityId,
    description,
    created_at: new Date().toISOString(),
  });
  if (error) {
    console.error(`[adminKycOrchestrator] Audit log failed for ${action} (${entityId}):`, error);
  }
}

export async function approveRenterKyc(
  userId: string,
  actor: KycActor
): Promise<KycOrchestratorResult> {
  uuidSchema.parse(userId);
  const supabaseAdmin = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { error: profileErr } = await supabaseAdmin
    .from('user_profiles')
    .update({
      kyc_status: 'APPROVED',
      kyc_rejection_reason: null,
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (profileErr) throw profileErr;

  const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
    user_id: userId,
    title: 'KYC Verification Approved',
    message: 'Your identity verification (KYC) has been approved. Your account is now verified.',
    type: 'KYC_UPDATE',
    is_read: false,
  });
  if (notifErr) {
    console.warn(`[adminKycOrchestrator] Renter notification warning for ${userId}:`, notifErr.message);
  }

  await logKycAudit(actor, 'APPROVE_KYC', 'USER', userId, 'Renter KYC approval completed (role preserved).');

  revalidatePath('/admin');
  revalidatePath('/admin/kyc');
  revalidatePath('/dashboard');
  revalidatePath('/dashboard/profile');

  return { success: true, payoutSetupStatus: 'SKIPPED' };
}

export async function approveOwnerKyc(
  userId: string,
  actor: KycActor
): Promise<KycOrchestratorResult> {
  uuidSchema.parse(userId);
  const supabaseAdmin = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  // 1. Approve owner_kyc_applications row if it exists
  const { error: kycErr } = await supabaseAdmin
    .from('owner_kyc_applications')
    .update({
      status: 'APPROVED',
      rejection_reason: null,
      reviewed_by: actor.id,
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('user_id', userId)
    .select();
  if (kycErr) throw kycErr;

  // 2. Always update canonical user_profiles KYC status
  const { error: profileErr } = await supabaseAdmin
    .from('user_profiles')
    .update({
      kyc_status: 'APPROVED',
      kyc_rejection_reason: null,
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (profileErr) throw profileErr;

  // 3. Reconcile store_onboarding_profiles & unlock vehicle/listing gates (skip partial DRAFT rows missing PAN vault fields)
  const { error: storeErr } = await supabaseAdmin
    .from('store_onboarding_profiles')
    .update({
      onboarding_status: 'APPROVED',
      vehicle_gate_status: 'APPROVED',
      listing_gate_status: 'PUBLISHED',
      rejection_reason: null,
      reviewed_at: nowIso,
      reviewed_by: actor.id,
      updated_at: nowIso,
    })
    .eq('owner_user_id', userId)
    .not('pan_ciphertext', 'is', null)
    .not('pan_hash', 'is', null)
    .not('pan_last4', 'is', null);
  if (storeErr) throw storeErr;

  // 4. Sync canonical owner_accounts compliance & marketplace status
  const { error: ownerAccountErr } = await supabaseAdmin
    .from('owner_accounts')
    .update({
      onboarding_status: 'APPROVED',
      marketplace_status: 'ACTIVE',
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (ownerAccountErr) throw ownerAccountErr;

  // 5. Promote users.user_type to OWNER unless account is already ADMIN / SUPER_ADMIN (fail-closed on DB read error)
  const { data: existingUser, error: existingUserErr } = await supabaseAdmin
    .from('users')
    .select('user_type')
    .eq('id', userId)
    .maybeSingle();

  if (existingUserErr) throw existingUserErr;
  if (!existingUser) {
    throw new Error('Target user not found.');
  }

  const currentRole = String(existingUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
  if (currentRole !== 'ADMIN' && currentRole !== 'SUPER_ADMIN') {
    const { error: userErr } = await supabaseAdmin
      .from('users')
      .update({ user_type: 'OWNER', updated_at: nowIso })
      .eq('id', userId);
    if (userErr) throw userErr;
  }

  // 6. Provision / verify RazorpayX payout account if bank/UPI details exist
  let payoutSetupStatus: 'READY' | 'DEFERRED' | 'SKIPPED' = 'SKIPPED';
  let contactId: string | null = null;
  let fundAccountId: string | null = null;
  try {
    const setupRes = await setupOwnerKycPayoutAccount(userId);
    if (setupRes?.success) {
      payoutSetupStatus = 'READY';
      contactId = setupRes.contact_id ?? null;
      fundAccountId = setupRes.fund_account_id ?? null;
    } else {
      payoutSetupStatus = 'DEFERRED';
    }
  } catch (err: any) {
    console.warn(`[adminKycOrchestrator] RazorpayX setup warning for ${userId}:`, err?.message || err);
    payoutSetupStatus = 'DEFERRED';
  }

  // 7. Notify owner
  const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
    user_id: userId,
    title: 'KYC Verification Approved',
    message: 'Your identity verification (KYC) has been approved. Your account is now verified.',
    type: 'KYC_UPDATE',
    is_read: false,
  });
  if (notifErr) {
    console.warn(`[adminKycOrchestrator] Notification insert warning for ${userId}:`, notifErr.message);
  }

  // 8. Audit log & cache invalidation
  await logKycAudit(actor, 'APPROVE_KYC', 'USER', userId, `Unified KYC approval completed (payout setup: ${payoutSetupStatus}).`);

  revalidatePath('/admin');
  revalidatePath('/admin/kyc-stores');
  revalidatePath('/admin/kyc-review');
  revalidatePath('/admin/compliance');
  revalidatePath('/owner/verification');
  revalidatePath('/dashboard');

  return { success: true, payoutSetupStatus, contact_id: contactId, fund_account_id: fundAccountId };
}

export async function rejectOwnerKyc(
  userId: string,
  reason: string,
  actor: KycActor
): Promise<KycOrchestratorResult> {
  uuidSchema.parse(userId);
  const cleanReason = z.string().trim().min(3, 'Rejection reason must be at least 3 characters.').parse(reason);
  const supabaseAdmin = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  // 1. Reject owner_kyc_applications row if present
  const { error: kycErr } = await supabaseAdmin
    .from('owner_kyc_applications')
    .update({
      status: 'REJECTED',
      rejection_reason: cleanReason,
      reviewed_by: actor.id,
      reviewed_at: nowIso,
      updated_at: nowIso,
    })
    .eq('user_id', userId)
    .select();
  if (kycErr) throw kycErr;

  // 2. Reject user_profiles
  const { error: profileErr } = await supabaseAdmin
    .from('user_profiles')
    .update({
      kyc_status: 'REJECTED',
      kyc_rejection_reason: cleanReason,
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (profileErr) throw profileErr;

  // 3. Reconcile store_onboarding_profiles (skip partial DRAFT rows missing PAN vault fields) & owner_accounts
  const { error: storeErr } = await supabaseAdmin
    .from('store_onboarding_profiles')
    .update({
      onboarding_status: 'REJECTED',
      vehicle_gate_status: 'REJECTED',
      listing_gate_status: 'DRAFT',
      rejection_reason: cleanReason,
      reviewed_at: nowIso,
      reviewed_by: actor.id,
      updated_at: nowIso,
    })
    .eq('owner_user_id', userId)
    .not('pan_ciphertext', 'is', null)
    .not('pan_hash', 'is', null)
    .not('pan_last4', 'is', null);
  if (storeErr) throw storeErr;

  const { error: ownerAccountErr } = await supabaseAdmin
    .from('owner_accounts')
    .update({
      onboarding_status: 'REJECTED',
      marketplace_status: 'RESTRICTED',
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (ownerAccountErr) throw ownerAccountErr;

  // 4. Notify user
  const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
    user_id: userId,
    title: 'KYC Verification Rejected',
    message: `Your KYC verification was rejected. Reason: ${cleanReason}. Please re-apply.`,
    type: 'KYC_UPDATE',
    is_read: false,
  });
  if (notifErr) {
    console.warn(`[adminKycOrchestrator] Reject notification warning for ${userId}:`, notifErr.message);
  }

  await logKycAudit(
    actor,
    'REJECT_KYC',
    'USER',
    userId,
    `Unified KYC rejection. Reason: ${cleanReason}`
  );

  revalidatePath('/admin');
  revalidatePath('/admin/kyc-stores');
  revalidatePath('/admin/kyc-review');
  revalidatePath('/admin/compliance');
  revalidatePath('/owner/verification');
  revalidatePath('/dashboard');

  return { success: true };
}

export async function requestOwnerKycChanges(
  storeId: string,
  adminNotes: string,
  actor: KycActor
): Promise<KycOrchestratorResult> {
  const parsedStoreId = uuidSchema.safeParse(typeof storeId === 'string' ? storeId.trim() : '');
  if (!parsedStoreId.success) {
    throw new Error('Invalid store identifier format.');
  }
  const validStoreId = parsedStoreId.data;
  const cleanNotes = z.string().trim().min(3, 'Admin notes must be at least 3 characters.').parse(adminNotes);
  const supabaseAdmin = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  // 1. Fetch store profile by store_id or owner_user_id using parameterized filters
  let { data: store, error: fetchErr } = await supabaseAdmin
    .from('store_onboarding_profiles')
    .select('store_id, owner_user_id')
    .eq('store_id', validStoreId)
    .maybeSingle();

  if (!fetchErr && !store) {
    const fallbackRes = await supabaseAdmin
      .from('store_onboarding_profiles')
      .select('store_id, owner_user_id')
      .eq('owner_user_id', validStoreId)
      .maybeSingle();
    store = fallbackRes.data;
    fetchErr = fallbackRes.error;
  }

  if (fetchErr || !store) {
    throw new Error(`Store onboarding profile not found for identifier: ${validStoreId}`);
  }

  const resolvedStoreId = store.store_id;
  const ownerUserId = store.owner_user_id;

  // 2. Update store_onboarding_profiles
  const { error: storeErr } = await supabaseAdmin
    .from('store_onboarding_profiles')
    .update({
      onboarding_status: 'CHANGES_REQUESTED',
      admin_notes: cleanNotes,
      rejection_reason: cleanNotes,
      reviewed_at: nowIso,
      reviewed_by: actor.id,
      updated_at: nowIso,
    })
    .eq('store_id', resolvedStoreId);
  if (storeErr) throw storeErr;

  // 3. Sync owner_kyc_applications, user_profiles & owner_accounts
  const { error: kycErr } = await supabaseAdmin
    .from('owner_kyc_applications')
    .update({ status: 'CHANGES_REQUESTED', rejection_reason: cleanNotes, updated_at: nowIso })
    .eq('user_id', ownerUserId);
  if (kycErr) throw kycErr;

  const { error: profileErr } = await supabaseAdmin
    .from('user_profiles')
    .update({ kyc_status: 'CHANGES_REQUESTED', kyc_rejection_reason: cleanNotes, updated_at: nowIso })
    .eq('user_id', ownerUserId);
  if (profileErr) throw profileErr;

  const { error: ownerAccountErr } = await supabaseAdmin
    .from('owner_accounts')
    .update({ onboarding_status: 'UNDER_REVIEW', marketplace_status: 'REVIEW_REQUIRED', updated_at: nowIso })
    .eq('user_id', ownerUserId);
  if (ownerAccountErr) throw ownerAccountErr;

  // 4. Notify owner
  const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
    user_id: ownerUserId,
    title: 'Action Required: KYC Changes Requested',
    message: `Our compliance team requested changes to your store onboarding application: "${cleanNotes}". Please update your details and resubmit.`,
    type: 'KYC_UPDATE',
    is_read: false,
  });
  if (notifErr) {
    console.warn(`[adminKycOrchestrator] Changes-requested notification warning for ${ownerUserId}:`, notifErr.message);
  }

  await logKycAudit(
    actor,
    'REQUEST_CHANGES_KYC',
    'STORE',
    validStoreId,
    `Requested KYC changes. Notes: ${cleanNotes}`
  );

  revalidatePath('/admin');
  revalidatePath('/owner/verification');

  return { success: true };
}
