// src/app/actions/admin.ts
// Production-ready, admin-RLS-compliant, TypeScript-strict
// Secure Server Actions for Admin Console mutations

'use server';

import { getCurrentUser } from '@/lib/auth';
import { createClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';

// Helper to get administrative Supabase client
function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('CRITICAL: SUPABASE_SERVICE_ROLE_KEY is missing. Cannot execute admin operations.');
  }
  return createClient(supabaseUrl, supabaseKey);
}

// Helper to assert current user is an authorized admin
async function assertAdmin() {
  const adminProfile = await getCurrentUser();
  if (!adminProfile || (adminProfile.role !== 'ADMIN' && adminProfile.role !== 'SUPER_ADMIN')) {
    throw new Error('Unauthorized: Administrative credentials required.');
  }
  return adminProfile;
}

export async function verifyUserKYCAction(userId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Approve the KYC store application (if it exists)
    const { data: kycData, error: kycErr } = await supabaseAdmin
      .from('owner_kyc_applications')
      .update({ status: 'APPROVED', updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .select();

    if (kycErr) throw kycErr;

    // 2. If no store application was updated (renter user), manually mark profile as verified and set KYC status + notification
    if (!kycData || kycData.length === 0) {
      const { error: profileErr } = await supabaseAdmin
        .from('user_profiles')
        .update({
          kyc_status: 'APPROVED',
          updated_at: new Date().toISOString()
        })
        .eq('user_id', userId);

      if (profileErr) throw profileErr;

      // Update business_owners table if it exists for this user (safely no-op if not)
      await supabaseAdmin
        .from('business_owners')
        .update({
          is_verified: true,
          updated_at: new Date().toISOString()
        })
        .eq('user_id', userId);

      const { error: notifErr } = await supabaseAdmin
        .from('notifications')
        .insert({
          user_id: userId,
          title: 'KYC Verification Approved',
          message: 'Your identity verification (KYC) has been approved. Your account is now verified.',
          type: 'KYC_UPDATE',
          is_read: false
        });

      if (notifErr) throw notifErr;
    }

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] verifyUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Verification failed.' };
  }
}

export async function rejectUserKYCAction(userId: string, reason: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Reject the KYC store application (if it exists)
    const { data: kycData, error: kycErr } = await supabaseAdmin
      .from('owner_kyc_applications')
      .update({ 
        status: 'REJECTED', 
        rejection_reason: reason,
        updated_at: new Date().toISOString() 
      })
      .eq('user_id', userId)
      .select();

    if (kycErr) throw kycErr;

    // 2. Mark profile kyc_status as REJECTED
    const { error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        kyc_status: 'REJECTED',
        kyc_rejection_reason: reason,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    if (profileErr) throw profileErr;

    // Update business_owners table if it exists for this user (safely no-op if not)
    await supabaseAdmin
      .from('business_owners')
      .update({
        is_verified: false,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    // 3. If no store application was updated (renter user), insert notification manually
    if (!kycData || kycData.length === 0) {
      const { error: notifErr } = await supabaseAdmin
        .from('notifications')
        .insert({
          user_id: userId,
          title: 'KYC Verification Rejected',
          message: `Your KYC verification was rejected. Reason: ${reason}. Please re-apply.`,
          type: 'KYC_UPDATE',
          is_read: false
        });
      if (notifErr) throw notifErr;
    }

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] rejectUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Rejection failed.' };
  }
}

export async function suspendUserAction(userId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('users')
      .update({
        is_active: false,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (error) throw error;

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] suspendUser failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Suspension failed.' };
  }
}

export async function unsuspendUserAction(userId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('users')
      .update({
        is_active: true,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (error) throw error;

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] unsuspendUser failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Unsuspension failed.' };
  }
}

export async function verifyOwnerAction(ownerId: string) {
  return verifyUserKYCAction(ownerId);
}

export async function approveListingAction(listingId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('listings')
      .update({
        is_published: true,
        is_available: true,
        updated_at: new Date().toISOString()
      })
      .eq('id', listingId);

    if (error) throw error;

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] approveListing failed for ${listingId}:`, err.message || err);
    return { error: err.message || 'Listing approval failed.' };
  }
}

export async function rejectListingAction(listingId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('listings')
      .update({
        is_published: false,
        is_available: false,
        status: 'REJECTED',
        deleted_at: new Date().toISOString()
      })
      .eq('id', listingId);

    if (error) throw error;

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] rejectListing failed for ${listingId}:`, err.message || err);
    return { error: err.message || 'Listing rejection failed.' };
  }
}

export async function deleteUserAction(userId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('users')
      .delete()
      .eq('id', userId);

    if (error) throw error;

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] deleteUser failed for ${userId}:`, err.message || err);
    return { error: err.message || 'User deletion failed.' };
  }
}

export async function deleteListingAction(listingId: string) {
  return rejectListingAction(listingId);
}

export async function getKYCDocumentSignedUrlAction(filepath: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();
    
    let cleanPath = filepath;
    if (cleanPath.includes('kyc-documents/')) {
      cleanPath = cleanPath.substring(cleanPath.indexOf('kyc-documents/') + 'kyc-documents/'.length);
    }
    if (cleanPath.includes('?')) {
      cleanPath = cleanPath.split('?')[0];
    }

    const { data, error } = await supabaseAdmin.storage
      .from('kyc-documents')
      .createSignedUrl(cleanPath, 3600);

    if (error) throw error;

    return { success: true, signedUrl: data.signedUrl };
  } catch (err: any) {
    console.error(`[adminActions] getKYCDocumentSignedUrl failed:`, err.message || err);
    return { error: err.message || 'Failed to generate signed URL.' };
  }
}

// ─── Phase 3: Administrative Financial Controls & Webhook Audit Logs ───

async function writeAuditLog(
  supabaseAdmin: any,
  adminId: string,
  adminEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  description: string
) {
  const { error } = await supabaseAdmin
    .from('admin_audit_logs')
    .insert({
      admin_user_id: adminId,
      admin_email: adminEmail,
      action,
      entity_type: entityType,
      entity_id: entityId,
      description,
      created_at: new Date().toISOString()
    });
  if (error) {
    console.error(`[adminActions] Failed to write audit log for ${action} on ${entityType} ${entityId}:`, error);
  }
}

export async function holdPayoutAction(payoutId: string) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch payout
    const { data: payout, error: getErr } = await supabaseAdmin
      .from('payouts')
      .select('*')
      .eq('id', payoutId)
      .single();

    if (getErr || !payout) throw new Error('Payout not found.');
    if (payout.status !== 'PENDING' && payout.status !== 'INITIATED') {
      throw new Error('Only PENDING or INITIATED payouts can be placed on hold.');
    }

    // 2. Update status
    const { error: updateErr } = await supabaseAdmin
      .from('payouts')
      .update({
        status: 'ON_HOLD',
        updated_at: new Date().toISOString()
      })
      .eq('id', payoutId);

    if (updateErr) throw updateErr;

    // 3. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'HOLD_PAYOUT',
      'PAYOUT',
      payoutId,
      'Payout placed on hold manually by admin.'
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] holdPayout failed for ${payoutId}:`, err.message || err);
    return { error: err.message || 'Failed to place payout on hold.' };
  }
}

export async function releasePayoutAction(payoutId: string) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch payout
    const { data: payout, error: getErr } = await supabaseAdmin
      .from('payouts')
      .select('*')
      .eq('id', payoutId)
      .single();

    if (getErr || !payout) throw new Error('Payout not found.');
    if (payout.status !== 'ON_HOLD') {
      throw new Error('Only ON_HOLD payouts can be released.');
    }

    // 2. Update status back to PENDING
    const { error: updateErr } = await supabaseAdmin
      .from('payouts')
      .update({
        status: 'PENDING',
        updated_at: new Date().toISOString()
      })
      .eq('id', payoutId);

    if (updateErr) throw updateErr;

    // 3. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'RELEASE_PAYOUT',
      'PAYOUT',
      payoutId,
      'Payout released from hold manually by admin.'
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] releasePayout failed for ${payoutId}:`, err.message || err);
    return { error: err.message || 'Failed to release payout.' };
  }
}

export async function forceSuccessPayoutAction(payoutId: string) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch payout
    const { data: payout, error: getErr } = await supabaseAdmin
      .from('payouts')
      .select('*')
      .eq('id', payoutId)
      .single();

    if (getErr || !payout) throw new Error('Payout not found.');
    if (payout.status === 'SUCCESS') {
      throw new Error('Payout is already successful.');
    }

    // 2. Update status to SUCCESS
    const { error: updateErr } = await supabaseAdmin
      .from('payouts')
      .update({
        status: 'SUCCESS',
        executed_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', payoutId);

    if (updateErr) throw updateErr;

    // 3. Update booking escrow to PAID_OUT
    const { error: bookingUpdateErr } = await supabaseAdmin
      .from('bookings')
      .update({
        escrow_status: 'PAID_OUT',
        status: 'COMPLETED',
        booking_status: 'COMPLETED',
        updated_at: new Date().toISOString()
      })
      .eq('id', payout.booking_id);

    if (bookingUpdateErr) throw bookingUpdateErr;

    // 4. Insert Ledger row for double entry
    const rpPayoutId = payout.rp_payout_id || `pout_force_${payoutId.replace(/-/g, '').substring(0, 10)}`;
    const { error: ledgerErr } = await supabaseAdmin
      .from('ledger_transactions')
      .insert({
        booking_id: payout.booking_id,
        account: 'OWNER_ESCROW',
        amount: Number(payout.net_amount),
        description: 'Net payout transferred to owner bank/UPI (Force Success)',
        reference_id: rpPayoutId,
        created_at: new Date().toISOString()
      });

    if (ledgerErr) throw ledgerErr;

    // 5. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'FORCE_SUCCESS_PAYOUT',
      'PAYOUT',
      payoutId,
      `Payout status forced to SUCCESS by admin. Booking escrow marked PAID_OUT.`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] forceSuccessPayout failed for ${payoutId}:`, err.message || err);
    return { error: err.message || 'Failed to force payout success.' };
  }
}

export async function forceFailedPayoutAction(payoutId: string, reason: string) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch payout
    const { data: payout, error: getErr } = await supabaseAdmin
      .from('payouts')
      .select('*')
      .eq('id', payoutId)
      .single();

    if (getErr || !payout) throw new Error('Payout not found.');
    if (payout.status === 'SUCCESS') {
      throw new Error('Cannot fail a successful payout.');
    }

    // 2. Update status to FAILED
    const { error: updateErr } = await supabaseAdmin
      .from('payouts')
      .update({
        status: 'FAILED',
        failure_reason: reason || 'Manually failed by admin',
        updated_at: new Date().toISOString()
      })
      .eq('id', payoutId);

    if (updateErr) throw updateErr;

    // 3. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'FORCE_FAILED_PAYOUT',
      'PAYOUT',
      payoutId,
      `Payout status forced to FAILED by admin. Reason: ${reason || 'Manually failed by admin'}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] forceFailedPayout failed for ${payoutId}:`, err.message || err);
    return { error: err.message || 'Failed to force payout failure.' };
  }
}

export async function verifyOwnerPayoutAccountAction(
  accountId: string, 
  fundAccountId?: string, 
  verificationRef?: string
) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch account
    const { data: account, error: getErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .select('*')
      .eq('id', accountId)
      .single();

    if (getErr || !account) throw new Error('Owner payout account not found.');

    if (account.status === 'SUSPENDED') {
      throw new Error('Cannot verify a SUSPENDED account. Lift suspension first.');
    }

    const targetFundAccountId = fundAccountId || account.fund_account_id || `fa_mock_${accountId.replace(/-/g, '').substring(0, 12)}`;
    const targetRef = verificationRef || 'ref_admin_manual';

    // 2. Update status to VERIFIED
    const { error: updateErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .update({
        status: 'VERIFIED',
        fund_account_id: targetFundAccountId,
        verification_ref: targetRef,
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', accountId);

    if (updateErr) throw updateErr;

    // 3. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'VERIFY_PAYOUT_ACCOUNT',
      'OWNER_PAYOUT_ACCOUNT',
      accountId,
      `Onboarding payout account verified manually by admin. Fund Account ID: ${targetFundAccountId}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] verifyOwnerPayoutAccount failed for ${accountId}:`, err.message || err);
    return { error: err.message || 'Failed to verify payout account.' };
  }
}

export async function suspendOwnerPayoutAccountAction(accountId: string) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch account
    const { data: account, error: getErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .select('*')
      .eq('id', accountId)
      .single();

    if (getErr || !account) throw new Error('Owner payout account not found.');

    // 2. Update status to SUSPENDED
    const { error: updateErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .update({
        status: 'SUSPENDED',
        updated_at: new Date().toISOString()
      })
      .eq('id', accountId);

    if (updateErr) throw updateErr;

    // 3. Compliance Cascade: Place all PENDING and INITIATED payouts for this owner on hold
    const { data: pendingPayouts } = await supabaseAdmin
      .from('payouts')
      .select('id')
      .eq('owner_id', account.owner_id)
      .in('status', ['PENDING', 'INITIATED']);

    if (pendingPayouts && pendingPayouts.length > 0) {
      for (const payout of pendingPayouts) {
        await supabaseAdmin
          .from('payouts')
          .update({
            status: 'ON_HOLD',
            updated_at: new Date().toISOString()
          })
          .eq('id', payout.id);

        await writeAuditLog(
          supabaseAdmin,
          admin.id,
          admin.email,
          'HOLD_PAYOUT',
          'PAYOUT',
          payout.id,
          '[COMPLIANCE CASCADE] Automatically placing payout on hold due to suspended owner payout account.'
        );
      }
    }

    // 4. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'SUSPEND_PAYOUT_ACCOUNT',
      'OWNER_PAYOUT_ACCOUNT',
      accountId,
      'Payout account suspended by admin. Initiated compliance cascade to hold pending/initiated payouts.'
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] suspendOwnerPayoutAccount failed for ${accountId}:`, err.message || err);
    return { error: err.message || 'Failed to suspend payout account.' };
  }
}

export async function blockOwnerPayoutAccountAction(accountId: string) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch account
    const { data: account, error: getErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .select('*')
      .eq('id', accountId)
      .single();

    if (getErr || !account) throw new Error('Owner payout account not found.');

    // 2. Update status to BLOCKED
    const { error: updateErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .update({
        status: 'BLOCKED',
        updated_at: new Date().toISOString()
      })
      .eq('id', accountId);

    if (updateErr) throw updateErr;

    // 3. Compliance Cascade: Place all PENDING and INITIATED payouts on hold
    const { data: pendingPayouts } = await supabaseAdmin
      .from('payouts')
      .select('id')
      .eq('owner_id', account.owner_id)
      .in('status', ['PENDING', 'INITIATED']);

    if (pendingPayouts && pendingPayouts.length > 0) {
      for (const payout of pendingPayouts) {
        await supabaseAdmin
          .from('payouts')
          .update({
            status: 'ON_HOLD',
            updated_at: new Date().toISOString()
          })
          .eq('id', payout.id);

        await writeAuditLog(
          supabaseAdmin,
          admin.id,
          admin.email,
          'HOLD_PAYOUT',
          'PAYOUT',
          payout.id,
          '[COMPLIANCE CASCADE] Automatically placing payout on hold due to blocked owner payout account.'
        );
      }
    }

    // 4. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'BLOCK_PAYOUT_ACCOUNT',
      'OWNER_PAYOUT_ACCOUNT',
      accountId,
      'Payout account blocked by admin. Initiated compliance cascade to hold pending/initiated payouts.'
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] blockOwnerPayoutAccount failed for ${accountId}:`, err.message || err);
    return { error: err.message || 'Failed to block payout account.' };
  }
}

export async function reinstateOwnerPayoutAccountAction(
  accountId: string,
  verificationRef?: string
) {
  try {
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch account
    const { data: account, error: getErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .select('*')
      .eq('id', accountId)
      .single();

    if (getErr || !account) throw new Error('Owner payout account not found.');
    if (account.status === 'PENDING') {
      throw new Error('Account is PENDING — use verify action instead of reinstate.');
    }

    const targetRef = verificationRef || 'ref_admin_reinstate';

    // 2. Update status back to VERIFIED
    const { error: updateErr } = await supabaseAdmin
      .from('owner_payout_accounts')
      .update({
        status: 'VERIFIED',
        verification_ref: targetRef,
        verified_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      })
      .eq('id', accountId);

    if (updateErr) throw updateErr;

    // 3. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'REINSTATE_PAYOUT_ACCOUNT',
      'OWNER_PAYOUT_ACCOUNT',
      accountId,
      `Payout account reinstated manually by admin. Verification Reference: ${targetRef}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] reinstateOwnerPayoutAccount failed for ${accountId}:`, err.message || err);
    return { error: err.message || 'Failed to reinstate payout account.' };
  }
}

