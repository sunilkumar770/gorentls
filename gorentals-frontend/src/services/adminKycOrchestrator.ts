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

export async function approveOwnerKyc(
  userId: string,
  actor: KycActor
): Promise<KycOrchestratorResult> {
  uuidSchema.parse(userId);
  const supabaseAdmin = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  // 1. Update user_profiles canonical KYC state
  const { error: profileErr } = await supabaseAdmin
    .from('user_profiles')
    .update({
      kyc_status: 'APPROVED',
      kyc_rejection_reason: null,
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (profileErr) throw profileErr;

  // 2. Sync users table
  const { error: userErr } = await supabaseAdmin
    .from('users')
    .update({
      kyc_status: 'APPROVED',
      is_verified: true,
      updated_at: nowIso,
    })
    .eq('id', userId);
  if (userErr) throw userErr;

  // 3. Sync owner_stores row if one exists for this owner
  const { error: storeErr } = await supabaseAdmin
    .from('owner_stores')
    .update({
      kyc_status: 'APPROVED',
      verification_status: 'APPROVED',
      updated_at: nowIso,
    })
    .eq('owner_id', userId);
  if (storeErr) {
    console.warn(`[adminKycOrchestrator] owner_stores sync warning for ${userId}:`, storeErr.message);
  }

  // 4. Provision / verify RazorpayX payout account if bank/UPI details exist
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

  // 5. Notify user
  const { error: notifErr } = await supabaseAdmin.from('notifications').insert({
    user_id: userId,
    title: 'KYC Approved',
    message: 'Your KYC verification has been approved. You can now publish vehicles and receive payouts.',
    type: 'KYC_APPROVED',
    is_read: false,
    created_at: nowIso,
  });
  if (notifErr) {
    console.warn(`[adminKycOrchestrator] Notification insert warning for ${userId}:`, notifErr.message);
  }

  // 6. Audit log & cache invalidation
  await logKycAudit(
    actor,
    'APPROVE_KYC',
    'USER',
    userId,
    `Unified KYC approval completed (payout setup: ${payoutSetupStatus}).`
  );

  revalidatePath('/admin');
  revalidatePath('/owner/verification');
  revalidatePath('/dashboard');

  return {
    success: true,
    payoutSetupStatus,
    contact_id: contactId,
    fund_account_id: fundAccountId,
  };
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

  const { error: profileErr } = await supabaseAdmin
    .from('user_profiles')
    .update({
      kyc_status: 'REJECTED',
      kyc_rejection_reason: cleanReason,
      updated_at: nowIso,
    })
    .eq('user_id', userId);
  if (profileErr) throw profileErr;

  const { error: userErr } = await supabaseAdmin
    .from('users')
    .update({
      kyc_status: 'REJECTED',
      is_verified: false,
      updated_at: nowIso,
    })
    .eq('id', userId);
  if (userErr) throw userErr;

  const { error: storeErr } = await supabaseAdmin
    .from('owner_stores')
    .update({
      kyc_status: 'REJECTED',
      verification_status: 'REJECTED',
      rejection_reason: cleanReason,
      updated_at: nowIso,
    })
    .eq('owner_id', userId);
  if (storeErr) {
    console.warn(`[adminKycOrchestrator] owner_stores reject sync warning for ${userId}:`, storeErr.message);
  }

  await supabaseAdmin.from('notifications').insert({
    user_id: userId,
    title: 'KYC Verification Rejected',
    message: `Your KYC submission was rejected: ${cleanReason}`,
    type: 'KYC_REJECTED',
    is_read: false,
    created_at: nowIso,
  });

  await logKycAudit(
    actor,
    'REJECT_KYC',
    'USER',
    userId,
    `Unified KYC rejection. Reason: ${cleanReason}`
  );

  revalidatePath('/admin');
  revalidatePath('/owner/verification');
  revalidatePath('/dashboard');

  return { success: true };
}

export async function requestOwnerKycChanges(
  storeId: string,
  adminNotes: string,
  actor: KycActor
): Promise<KycOrchestratorResult> {
  uuidSchema.parse(storeId);
  const cleanNotes = z.string().trim().min(3, 'Admin notes must be at least 3 characters.').parse(adminNotes);
  const supabaseAdmin = getSupabaseAdminClient();
  const nowIso = new Date().toISOString();

  const { data: store, error: storeErr } = await supabaseAdmin
    .from('owner_stores')
    .update({
      kyc_status: 'CHANGES_REQUESTED',
      verification_status: 'CHANGES_REQUESTED',
      admin_notes: cleanNotes,
      updated_at: nowIso,
    })
    .eq('id', storeId)
    .select('id, owner_id')
    .single();

  if (storeErr || !store) throw storeErr || new Error('Store not found.');

  if (store.owner_id) {
    await supabaseAdmin.from('notifications').insert({
      user_id: store.owner_id,
      title: 'Action Required: KYC Changes Requested',
      message: `Please update your KYC documents: ${cleanNotes}`,
      type: 'KYC_CHANGES_REQUESTED',
      is_read: false,
      created_at: nowIso,
    });
  }

  await logKycAudit(
    actor,
    'REQUEST_CHANGES_KYC',
    'STORE',
    storeId,
    `Requested KYC changes. Notes: ${cleanNotes}`
  );

  revalidatePath('/admin');
  revalidatePath('/owner/verification');

  return { success: true };
}
