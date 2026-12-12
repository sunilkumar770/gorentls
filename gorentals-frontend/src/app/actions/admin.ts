// src/app/actions/admin.ts
// Production-ready, admin-RLS-compliant, TypeScript-strict
// Secure Server Actions for Admin Console mutations

'use server';

import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { setupOwnerKycPayoutAccount } from '@/services/kycPayoutSetup';
import { getTodayIST } from '@/lib/date-utils';
import { CANONICAL_ACTIVE_BOOKING_STATUSES } from '@/constants/bookingStatus';

const uuidSchema = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Invalid UUID');

const BLOCKING_DELETE_BOOKING_STATUSES = [
  'PENDING_PAYMENT',
  ...CANONICAL_ACTIVE_BOOKING_STATUSES,
] as const;

// Helper to assert current user is an authorized admin
async function assertAdmin() {
  const adminProfile = await getCurrentUser();
  if (!adminProfile || (adminProfile.role !== 'ADMIN' && adminProfile.role !== 'SUPER_ADMIN')) {
    throw new Error('Unauthorized: Administrative credentials required.');
  }

  // Server-side database verification of admin role and active account status
  const supabaseAdmin = getSupabaseAdminClient();
  const { data: dbUser, error } = await supabaseAdmin
    .from('users')
    .select('id, user_type, is_active')
    .eq('id', adminProfile.id)
    .maybeSingle();

  if (error || !dbUser) {
    throw new Error('Unauthorized: Database administrative verification failed.');
  }

  if (dbUser.is_active === false || dbUser.is_active === null) {
    throw new Error('Unauthorized: Administrative account is deactivated.');
  }

  const verifiedRole = (dbUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
  if (verifiedRole !== 'ADMIN' && verifiedRole !== 'SUPER_ADMIN') {
    throw new Error('Unauthorized: Insufficient administrative privileges.');
  }

  return { ...adminProfile, verifiedRole };
}

async function assertTargetUserMutable(
  supabaseAdmin: ReturnType<typeof getSupabaseAdminClient>,
  actor: { id: string; verifiedRole: string },
  targetUserId: string,
  actionLabel: string
) {
  uuidSchema.parse(targetUserId);
  if (targetUserId === actor.id) {
    throw new Error(`You cannot ${actionLabel} your own account.`);
  }

  const { data: targetUser, error } = await supabaseAdmin
    .from('users')
    .select('id, user_type')
    .eq('id', targetUserId)
    .maybeSingle();

  if (error || !targetUser) {
    throw new Error('Target user not found.');
  }

  const targetRole = (targetUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
  if (targetRole === 'SUPER_ADMIN' && actor.verifiedRole !== 'SUPER_ADMIN') {
    throw new Error(`Forbidden: Only a SUPER_ADMIN can ${actionLabel} a SUPER_ADMIN account.`);
  }
}

export async function verifyUserKYCAction(userId: string) {
  try {
    uuidSchema.parse(userId);
    const adminProfile = await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Approve the KYC store application (if it exists)
    const { data: kycData, error: kycErr } = await supabaseAdmin
      .from('owner_kyc_applications')
      .update({ status: 'APPROVED', updated_at: new Date().toISOString() })
      .eq('user_id', userId)
      .select();

    if (kycErr) throw kycErr;

    // 2. ALWAYS update user_profiles (OWN-03 fix:
    //    the old conditional skipped this when owner_kyc_applications had a row,
    //    leaving user_profiles.kyc_status stuck at 'PENDING' after admin approval)
    const { error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        kyc_status: 'APPROVED',
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    if (profileErr) throw profileErr;

    // 2b. Reconcile store_onboarding_profiles to APPROVED
    try {
      await supabaseAdmin
        .from('store_onboarding_profiles')
        .update({
          onboarding_status: 'APPROVED',
          reviewed_at: new Date().toISOString(),
          reviewed_by: adminProfile.id,
          updated_at: new Date().toISOString()
        })
        .eq('owner_user_id', userId);
    } catch (storeErr) {
      console.warn('[adminActions] Warning updating store_onboarding_profiles:', storeErr);
    }

    // 3. Reconcile users.user_type to OWNER so approved store operators are locked into Owner Command Center
    await supabaseAdmin
      .from('users')
      .update({
        user_type: 'OWNER',
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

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

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'VERIFY_USER_KYC',
      'USER',
      userId,
      'User KYC verification approved by admin.'
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] verifyUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Verification failed.' };
  }
}

export async function rejectUserKYCAction(userId: string, reason: string) {
  try {
    uuidSchema.parse(userId);
    const adminProfile = await assertAdmin();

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

    // 2b. Reconcile store_onboarding_profiles to REJECTED
    try {
      await supabaseAdmin
        .from('store_onboarding_profiles')
        .update({
          onboarding_status: 'REJECTED',
          rejection_reason: reason,
          reviewed_at: new Date().toISOString(),
          reviewed_by: adminProfile.id,
          updated_at: new Date().toISOString()
        })
        .eq('owner_user_id', userId);
    } catch (storeErr) {
      console.warn('[adminActions] Warning updating store_onboarding_profiles:', storeErr);
    }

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

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'REJECT_USER_KYC',
      'USER',
      userId,
      `User KYC verification rejected. Reason: ${reason}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] rejectUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Rejection failed.' };
  }
}

export async function requestChangesKYCAction(storeId: string, adminNotes: string) {
  try {
    const adminProfile = await assertAdmin();
    const parsedStoreId = uuidSchema.safeParse(typeof storeId === 'string' ? storeId.trim() : '');
    if (!parsedStoreId.success) {
      throw new Error('Invalid store identifier format.');
    }
    const validStoreId = parsedStoreId.data;
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch store profile by store_id or owner_user_id using parameterized filters (no .or() interpolation)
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
        admin_notes: adminNotes,
        rejection_reason: adminNotes,
        reviewed_at: new Date().toISOString(),
        reviewed_by: adminProfile.id,
        updated_at: new Date().toISOString()
      })
      .eq('store_id', resolvedStoreId);

    if (storeErr) throw storeErr;

    // 3. Sync to owner_kyc_applications if present
    await supabaseAdmin
      .from('owner_kyc_applications')
      .update({
        status: 'CHANGES_REQUESTED',
        rejection_reason: adminNotes,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', ownerUserId);

    // 4. Sync to user_profiles
    await supabaseAdmin
      .from('user_profiles')
      .update({
        kyc_status: 'CHANGES_REQUESTED',
        kyc_rejection_reason: adminNotes,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', ownerUserId);

    // 5. Send notification to owner
    await supabaseAdmin
      .from('notifications')
      .insert({
        user_id: ownerUserId,
        title: 'Action Required: KYC Changes Requested',
        message: `Our compliance team requested changes to your store onboarding application: "${adminNotes}". Please update your details and resubmit.`,
        type: 'KYC_UPDATE',
        is_read: false
      });

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'REQUEST_CHANGES_KYC',
      'STORE',
      storeId,
      `Requested KYC changes. Notes: ${adminNotes}`
    );

    revalidatePath('/admin');
    revalidatePath('/owner/verification');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] requestChangesKYCAction failed for ${storeId}:`, err.message || err);
    return { error: err.message || 'Failed to request changes.' };
  }
}

export async function suspendUserAction(userId: string) {
  try {
    const adminProfile = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();
    await assertTargetUserMutable(supabaseAdmin, adminProfile, userId, 'suspend');

    const nowIso = new Date().toISOString();

    const { error } = await supabaseAdmin
      .from('users')
      .update({
        is_active: false,
        updated_at: nowIso,
      })
      .eq('id', userId);

    if (error) throw error;

    // Unpublish any listings owned by the suspended user so they cannot be booked
    const { error: listingErr } = await supabaseAdmin
      .from('listings')
      .update({
        is_published: false,
        is_available: false,
        is_bookable: false,
        updated_at: nowIso,
      })
      .eq('owner_id', userId);

    if (listingErr) {
      console.warn(`[adminActions] Failed to unpublish listings for suspended user ${userId}:`, listingErr.message);
    }

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'SUSPEND_USER',
      'USER',
      userId,
      'User account suspended and owned listings unpublished by admin.'
    );

    revalidatePath('/admin');
    revalidatePath('/search');
    revalidatePath('/');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] suspendUser failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Suspension failed.' };
  }
}

export async function unsuspendUserAction(userId: string) {
  try {
    const adminProfile = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();
    await assertTargetUserMutable(supabaseAdmin, adminProfile, userId, 'unsuspend');

    const { error } = await supabaseAdmin
      .from('users')
      .update({
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (error) throw error;

    // Clear any Auth ban previously set by deleteUserAction so the user can authenticate again
    const { error: unbanErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: 'none',
    });
    if (unbanErr) {
      console.warn(`[adminActions] Auth unban warning for ${userId}:`, unbanErr.message);
    }

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'UNSUSPEND_USER',
      'USER',
      userId,
      'User account unsuspended and Auth ban cleared by admin.'
    );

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
    uuidSchema.parse(listingId);
    const adminProfile = await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    // Compliance Gate & Category Evaluation
    const { data: listingData } = await supabaseAdmin
      .from('listings')
      .select('owner_id, state, location, category')
      .eq('id', listingId)
      .maybeSingle();

    if (!listingData) {
      return { error: 'Listing not found.' };
    }

    const ALLOWED_TRAVEL_CATEGORIES = new Set([
      'cars',
      'bikes',
      'vans',
      'tempo_travellers',
      'mini_buses',
      'buses',
    ]);
    const normalizedCategory = (listingData.category || '').toLowerCase().trim().replace(/-/g, '_');
    if (!ALLOWED_TRAVEL_CATEGORIES.has(normalizedCategory)) {
      return {
        error: `Cannot approve non-travel listing category '${listingData.category}'. Allowed categories: cars, bikes, vans, tempo_travellers, mini_buses, buses.`,
      };
    }

    if (listingData.owner_id) {
      const { evaluateListingActivationGate } = await import('@/lib/compliance/gates');
      const gateResult = await evaluateListingActivationGate(
        listingData.owner_id,
        listingData.state || listingData.location || '36'
      );
      if (!gateResult.allowed) {
        return {
          error: `Listing activation blocked: ${gateResult.reason}`,
        };
      }
    }

    const { error } = await supabaseAdmin
      .from('listings')
      .update({
        is_published: true,
        is_available: true,
        status: 'active',
        is_bookable: true,
        verification_status: 'VERIFIED',
        updated_at: new Date().toISOString()
      })
      .eq('id', listingId);

    if (error) throw error;

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'APPROVE_LISTING',
      'LISTING',
      listingId,
      'Listing approved and marked bookable by admin.'
    );

    revalidatePath('/admin');
    revalidatePath('/search');
    revalidatePath('/');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] approveListing failed for ${listingId}:`, err.message || err);
    return { error: err.message || 'Listing approval failed.' };
  }
}

export async function rejectListingAction(listingId: string) {
  try {
    uuidSchema.parse(listingId);
    const adminProfile = await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('listings')
      .update({
        is_published: false,
        is_available: false,
        is_bookable: false,
        status: 'draft',
        verification_status: 'REJECTED',
        updated_at: new Date().toISOString()
      })
      .eq('id', listingId);

    if (error) throw error;

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'REJECT_LISTING',
      'LISTING',
      listingId,
      'Listing rejected and marked non-bookable by admin.'
    );

    revalidatePath('/admin');
    revalidatePath('/search');
    revalidatePath('/');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] rejectListing failed for ${listingId}:`, err.message || err);
    return { error: err.message || 'Listing rejection failed.' };
  }
}

export async function deleteUserAction(userId: string) {
  try {
    const adminProfile = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();
    await assertTargetUserMutable(supabaseAdmin, adminProfile, userId, 'delete');

    const blockingStatusCsv = BLOCKING_DELETE_BOOKING_STATUSES.join(',');
    const statusOrFilter = `status.in.(${blockingStatusCsv}),booking_status.in.(${blockingStatusCsv})`;

    // 1a. Block if user has active bookings as a RENTER
    const { data: activeRenterBookings, error: renterBkgErr } = await supabaseAdmin
      .from('bookings')
      .select('id')
      .eq('renter_id', userId)
      .or(statusOrFilter)
      .limit(1);

    if (renterBkgErr) throw renterBkgErr;
    if (activeRenterBookings && activeRenterBookings.length > 0) {
      throw new Error('Cannot delete user with active renter bookings.');
    }

    // 1b. Block if user has active bookings as an OWNER on any of their listings
    const { data: ownedListings, error: ownedListErr } = await supabaseAdmin
      .from('listings')
      .select('id')
      .eq('owner_id', userId);

    if (ownedListErr) throw ownedListErr;
    const ownedListingIds = (ownedListings || []).map((l: { id: string }) => l.id);

    if (ownedListingIds.length > 0) {
      const { data: activeOwnerBookings, error: ownerBkgErr } = await supabaseAdmin
        .from('bookings')
        .select('id')
        .in('listing_id', ownedListingIds)
        .or(statusOrFilter)
        .limit(1);

      if (ownerBkgErr) throw ownerBkgErr;
      if (activeOwnerBookings && activeOwnerBookings.length > 0) {
        throw new Error('Cannot delete owner with active bookings on their listings.');
      }
    }

    // 1c. Block if user has pending or processing payouts
    const { data: pendingPayouts, error: payErr } = await supabaseAdmin
      .from('payouts')
      .select('id')
      .eq('owner_id', userId)
      .in('status', ['PENDING', 'PROCESSING'])
      .limit(1);

    if (payErr) throw payErr;
    if (pendingPayouts && pendingPayouts.length > 0) {
      throw new Error('Cannot delete user with pending payouts.');
    }

    const nowIso = new Date().toISOString();

    // 2. Soft-deactivate user record to preserve financial/booking referential integrity
    const { error } = await supabaseAdmin
      .from('users')
      .update({
        is_active: false,
        updated_at: nowIso,
      })
      .eq('id', userId);

    if (error) throw error;

    // 3. Unpublish any listings owned by this user so they cannot be discovered or booked
    if (ownedListingIds.length > 0) {
      const { error: unpubErr } = await supabaseAdmin
        .from('listings')
        .update({
          is_published: false,
          is_available: false,
          is_bookable: false,
          updated_at: nowIso,
        })
        .eq('owner_id', userId);

      if (unpubErr) {
        console.warn(`[adminActions] Failed to unpublish listings for deleted user ${userId}:`, unpubErr.message);
      }
    }

    // 4. Ban Supabase Auth identity so existing/future sessions cannot authenticate
    const { error: authBanErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: '876000h',
    });
    if (authBanErr) {
      console.warn(`[adminActions] Auth ban warning for ${userId}:`, authBanErr.message);
    }

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'DELETE_USER',
      'USER',
      userId,
      'User soft-deactivated, owned listings unpublished, and Auth account banned by admin.'
    );

    revalidatePath('/admin');
    revalidatePath('/search');
    revalidatePath('/');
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
    uuidSchema.parse(payoutId);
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
    uuidSchema.parse(payoutId);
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
    uuidSchema.parse(payoutId);
    const admin = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Fetch payout
    const { data: payout, error: fetchErr } = await supabaseAdmin
      .from('payouts')
      .select('*')
      .eq('id', payoutId)
      .single();

    if (fetchErr || !payout) throw new Error('Payout record not found.');
    if (payout.status === 'SUCCESS') {
      throw new Error('Payout is already successful.');
    }

    const previousStatus = payout.status;

    // 2. Atomic CAS lock to prevent concurrent/duplicate execution
    const { data: lockedPayout, error: lockErr } = await supabaseAdmin
      .from('payouts')
      .update({
        status: 'PROCESSING',
        updated_at: new Date().toISOString(),
      })
      .eq('id', payoutId)
      .neq('status', 'SUCCESS')
      .neq('status', 'PROCESSING')
      .select('id')
      .maybeSingle();

    if (lockErr) throw lockErr;
    if (!lockedPayout) {
      throw new Error('Payout is already processed or in progress.');
    }

    const rpPayoutId = payout.rp_payout_id || `pout_force_${payoutId.replace(/-/g, '').substring(0, 10)}`;

    // 3. Execute atomic DB RPC process_payout_success (payout + booking + double-entry ledger in 1 tx)
    const { error: rpcErr } = await supabaseAdmin.rpc('process_payout_success', {
      p_booking_id: payout.booking_id,
      p_rp_payout_id: rpPayoutId,
    });

    if (rpcErr) {
      const isMissingRpc = rpcErr.code === 'PGRST202' || rpcErr.code === '42883';
      if (!isMissingRpc) {
        // Roll back CAS lock so the payout is not permanently wedged in PROCESSING
        await supabaseAdmin
          .from('payouts')
          .update({
            status: previousStatus,
            updated_at: new Date().toISOString(),
          })
          .eq('id', payoutId)
          .eq('status', 'PROCESSING');
        throw rpcErr;
      }

      // Legacy fallback only when RPC does not exist; guarded by the CAS lock above
      const nowIso = new Date().toISOString();
      const { error: updateErr } = await supabaseAdmin
        .from('payouts')
        .update({
          status: 'SUCCESS',
          rp_payout_id: rpPayoutId,
          executed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', payoutId)
        .eq('status', 'PROCESSING');
      if (updateErr) throw updateErr;

      const { error: bookingUpdateErr } = await supabaseAdmin
        .from('bookings')
        .update({
          escrow_status: 'PAID_OUT',
          status: 'COMPLETED',
          booking_status: 'COMPLETED',
          updated_at: nowIso,
        })
        .eq('id', payout.booking_id);
      if (bookingUpdateErr) throw bookingUpdateErr;

      // Double-entry ledger rows matching process_payout_success (direction is NOT NULL)
      const { error: ledgerErr } = await supabaseAdmin
        .from('ledger_transactions')
        .insert([
          {
            booking_id: payout.booking_id,
            account: 'OWNER_ESCROW',
            direction: 'DEBIT',
            amount: Number(payout.net_amount),
            description: 'Net payout transferred to owner bank/UPI (Force Success)',
            reference_id: rpPayoutId,
            created_at: nowIso,
          },
          {
            booking_id: payout.booking_id,
            account: 'BANK_SETTLEMENT',
            direction: 'CREDIT',
            amount: Number(payout.net_amount),
            description: 'Net payout transferred to owner bank/UPI (Force Success)',
            reference_id: rpPayoutId,
            created_at: nowIso,
          },
        ]);
      if (ledgerErr) throw ledgerErr;
    }

    // 4. Write audit log
    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'FORCE_SUCCESS_PAYOUT',
      'PAYOUT',
      payoutId,
      `Admin forced payout ${payoutId} to SUCCESS (Ref: ${rpPayoutId}).`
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
    uuidSchema.parse(payoutId);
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
    uuidSchema.parse(accountId);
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
    uuidSchema.parse(accountId);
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
    uuidSchema.parse(accountId);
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
    uuidSchema.parse(accountId);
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

export async function getAdminOperationsMetrics() {
  try {
    await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    const todayDate = `${getTodayIST()}T00:00:00+05:30`;

    // ── 1. Today's Financial Summary ──
    const paymentsTodayPromise = supabaseAdmin
      .from('payments')
      .select('amount', { count: 'exact' })
      .eq('status', 'CAPTURED')
      .gte('created_at', todayDate);

    const refundsTodayPromise = supabaseAdmin
      .from('refund_outbox')
      .select('amount', { count: 'exact' })
      .eq('status', 'COMPLETED')
      .gte('updated_at', todayDate);

    const payoutsTodayPromise = supabaseAdmin
      .from('payouts')
      .select('net_amount', { count: 'exact' })
      .eq('status', 'SUCCESS')
      .gte('updated_at', todayDate);

    // Ledger imbalances
    const ledgerImbalancesPromise = supabaseAdmin.rpc('check_ledger_imbalances_count');

    // ── 2. Queue Health ──
    const pendingRefundsPromise = supabaseAdmin
      .from('refund_outbox')
      .select('id, created_at')
      .in('status', ['PENDING', 'FAILED'])
      .order('created_at', { ascending: true });

    const pendingPayoutsPromise = supabaseAdmin
      .from('payouts')
      .select('id, created_at')
      .in('status', ['PENDING', 'FAILED'])
      .order('created_at', { ascending: true });

    const openDisputesPromise = supabaseAdmin
      .from('disputes')
      .select('id, created_at')
      .eq('status', 'OPEN')
      .order('created_at', { ascending: true });

    // ── 3. Reconciliation ──
    const unresolvedMismatchesPromise = supabaseAdmin
      .from('payment_reconciliation_issues')
      .select('id, observed_at', { count: 'exact' })
      .is('resolved_at', null);

    const lastReconRunPromise = supabaseAdmin
      .from('payment_reconciliation_issues')
      .select('observed_at')
      .order('observed_at', { ascending: false })
      .limit(1);

    // ── 4. Recent Alerts (failures) ──
    const failedPayoutsPromise = supabaseAdmin
      .from('payouts')
      .select('id, booking_id, net_amount, failure_reason, updated_at')
      .eq('status', 'FAILED')
      .order('updated_at', { ascending: false })
      .limit(10);

    const failedRefundsPromise = supabaseAdmin
      .from('refund_outbox')
      .select('id, booking_id, amount, last_error, updated_at')
      .eq('status', 'FAILED')
      .order('updated_at', { ascending: false })
      .limit(10);

    const reconciliationMismatchesPromise = supabaseAdmin
      .from('payment_reconciliation_issues')
      .select('id, payment_id, db_amount, gateway_amount, notes, observed_at')
      .order('observed_at', { ascending: false })
      .limit(10);

    // Resolve all promises concurrently
    const [
      paymentsToday,
      refundsToday,
      payoutsToday,
      ledgerImbalancesRes,
      pendingRefunds,
      pendingPayouts,
      openDisputes,
      unresolvedMismatches,
      lastReconRun,
      failedPayouts,
      failedRefunds,
      reconMismatches
    ] = await Promise.all([
      paymentsTodayPromise,
      refundsTodayPromise,
      payoutsTodayPromise,
      ledgerImbalancesResPromiseFallback(supabaseAdmin), // Fallback safety helper
      pendingRefundsPromise,
      pendingPayoutsPromise,
      openDisputesPromise,
      unresolvedMismatchesPromise,
      lastReconRunPromise,
      failedPayoutsPromise,
      failedRefundsPromise,
      reconciliationMismatchesPromise
    ]);

    // Format queue oldest ages
    const getOldestAgeStr = (items: any[]) => {
      if (!items || items.length === 0) return 'N/A';
      const oldestDate = new Date(items[0].created_at);
      const diffMs = Date.now() - oldestDate.getTime();
      const diffMins = Math.floor(diffMs / (1000 * 60));
      if (diffMins < 60) return `${diffMins}m`;
      const diffHours = Math.floor(diffMins / 60);
      if (diffHours < 24) return `${diffHours}h`;
      return `${Math.floor(diffHours / 24)}d`;
    };

    // Combine recent alerts
    const alerts: any[] = [];

    (failedPayouts.data || []).forEach(p => {
      alerts.push({
        id: p.id,
        booking_id: p.booking_id,
        amount: Number(p.net_amount),
        reason: p.failure_reason || 'Unknown RazorpayX error',
        timestamp: p.updated_at,
        type: 'PAYOUT'
      });
    });

    (failedRefunds.data || []).forEach(r => {
      alerts.push({
        id: r.id,
        booking_id: r.booking_id,
        amount: Number(r.amount),
        reason: r.last_error || 'Razorpay refund API rejected',
        timestamp: r.updated_at,
        type: 'REFUND'
      });
    });

    (reconMismatches.data || []).forEach(m => {
      alerts.push({
        id: m.id,
        booking_id: m.payment_id,
        amount: Number(m.gateway_amount),
        reason: m.notes || 'Status or amount mismatch',
        timestamp: m.observed_at,
        type: 'RECONCILIATION'
      });
    });

    alerts.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      financials: {
        paymentsCapturedCount: paymentsToday.count || 0,
        paymentsCapturedSum: (paymentsToday.data || []).reduce((sum, p) => sum + Number(p.amount), 0),
        refundsProcessedCount: refundsToday.count || 0,
        refundsProcessedSum: (refundsToday.data || []).reduce((sum, r) => sum + Number(r.amount), 0),
        payoutsExecutedCount: payoutsToday.count || 0,
        payoutsExecutedSum: (payoutsToday.data || []).reduce((sum, p) => sum + Number(p.net_amount), 0),
        ledgerImbalanceCount: ledgerImbalancesRes
      },
      queues: {
        pendingRefundsCount: pendingRefunds.data?.length || 0,
        pendingRefundsOldest: getOldestAgeStr(pendingRefunds.data || []),
        pendingPayoutsCount: pendingPayouts.data?.length || 0,
        pendingPayoutsOldest: getOldestAgeStr(pendingPayouts.data || []),
        openDisputesCount: openDisputes.data?.length || 0,
        openDisputesOldest: getOldestAgeStr(openDisputes.data || [])
      },
      reconciliation: {
        unresolvedMismatchesCount: unresolvedMismatches.count || 0,
        lastReconRunTimestamp: lastReconRun.data?.[0]?.observed_at || 'Never'
      },
      alerts: alerts.slice(0, 20)
    };

  } catch (err: any) {
    console.error('[adminActions] getAdminOperationsMetrics failed:', err.message || err);
    throw err;
  }
}

// Fallback logic to check ledger imbalance counts programmatically if function doesn't exist
async function ledgerImbalancesResPromiseFallback(supabaseAdmin: any): Promise<number> {
  try {
    const { data, error } = await supabaseAdmin.rpc('check_ledger_imbalances_count');
    if (!error && data !== null) return Number(data);
  } catch (e) {}

  // Manual query fallback
  try {
    const { data } = await supabaseAdmin
      .from('ledger_transactions')
      .select('booking_id, direction, amount');

    if (!data) return 0;
    
    // Group and calculate imbalance count
    const balances: Record<string, number> = {};
    data.forEach((tx: any) => {
      const amt = Number(tx.amount);
      const mult = tx.direction === 'DEBIT' ? 1 : -1;
      balances[tx.booking_id] = (balances[tx.booking_id] || 0) + amt * mult;
    });

    let imbalanceCount = 0;
    Object.values(balances).forEach(bal => {
      if (Math.abs(bal) > 0.01) imbalanceCount++;
    });

    return imbalanceCount;
  } catch (err) {
    console.error('[ledgerImbalancesResPromiseFallback] Error auditing ledger imbalances:', err);
    throw err;
  }
}

/**
 * Audits ledger transactions for a booking or across the platform.
 * Enforces financial balance invariant (credits == debits).
 * Fails closed with { error: \'Ledger Imbalance Detected\' } if credits != debits.
 */
export async function auditLedgerAction(bookingId?: string) {
  try {
    await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    let query = supabaseAdmin
      .from('ledger_transactions')
      .select('booking_id, direction, amount');

    if (bookingId) {
      query = query.eq('booking_id', bookingId);
    }

    const { data, error } = await query;
    if (error) {
      console.error('[auditLedgerAction] Database query error:', error);
      return { error: error.message || 'Failed to query ledger transactions' };
    }

    if (!data || data.length === 0) {
      return { success: true, balanced: true, totalCredits: 0, totalDebits: 0, imbalanceCount: 0 };
    }

    let totalCredits = 0;
    let totalDebits = 0;
    const balances: Record<string, { debits: number; credits: number }> = {};

    data.forEach((tx: any) => {
      const amt = Number(tx.amount) || 0;
      const bId = tx.booking_id || 'unassigned';
      if (!balances[bId]) {
        balances[bId] = { debits: 0, credits: 0 };
      }
      if (tx.direction === 'DEBIT') {
        balances[bId].debits += amt;
        totalDebits += amt;
      } else {
        balances[bId].credits += amt;
        totalCredits += amt;
      }
    });

    let hasImbalance = false;
    let imbalanceCount = 0;

    if (Math.abs(totalCredits - totalDebits) > 0.001) {
      hasImbalance = true;
    }

    Object.values(balances).forEach(b => {
      if (Math.abs(b.credits - b.debits) > 0.001) {
        imbalanceCount++;
        hasImbalance = true;
      }
    });

    if (hasImbalance) {
      console.error('[auditLedgerAction] Fail closed: Ledger imbalance detected. Credits=' + totalCredits + ', Debits=' + totalDebits);
      return {
        error: 'Ledger Imbalance Detected',
        imbalanceCount,
        totalCredits,
        totalDebits
      };
    }

    return {
      success: true,
      balanced: true,
      totalCredits,
      totalDebits,
      imbalanceCount: 0
    };
  } catch (err: any) {
    console.error('[auditLedgerAction] Unexpected failure:', err);
    return { error: err.message || 'Ledger audit failure' };
  }
}

export async function approveKYCAction(userId: string) {
  try {
    uuidSchema.parse(userId);
    const adminProfile = await assertAdmin();

    console.log(`[adminActions] Triggering RazorpayX contact + fund account creation for ${userId}...`);
    const setupResult = await setupOwnerKycPayoutAccount(userId);
    if (!setupResult.success) {
      console.error(`[adminActions] approveKYCAction RazorpayX setup failed: status=${setupResult.status}, error=${setupResult.error}`);
      throw new Error(setupResult.error || 'Failed to setup RazorpayX contact and fund account');
    }

    console.log(`[adminActions] RazorpayX setup completed successfully:`, {
      contact_id: setupResult.contact_id,
      fund_account_id: setupResult.fund_account_id,
    });

    const supabaseAdmin = getSupabaseAdminClient();
    
    // Update kyc_status on user_profiles
    const { error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        kyc_status: 'APPROVED',
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    if (profileErr) throw profileErr;

    // Reconcile store_onboarding_profiles to APPROVED
    try {
      await supabaseAdmin
        .from('store_onboarding_profiles')
        .update({
          onboarding_status: 'APPROVED',
          reviewed_at: new Date().toISOString(),
          reviewed_by: adminProfile.id,
          updated_at: new Date().toISOString()
        })
        .eq('owner_user_id', userId);
    } catch (storeErr) {
      console.warn('[adminActions] Warning updating store_onboarding_profiles:', storeErr);
    }

    // Update user_type to OWNER on users table
    const { error: userErr } = await supabaseAdmin
      .from('users')
      .update({
        user_type: 'OWNER',
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (userErr) throw userErr;

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'APPROVE_KYC',
      'USER',
      userId,
      'Owner KYC and RazorpayX payout account approved by admin.'
    );

    // Send notifications, revalidate
    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] approveKYCAction failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Approval failed.' };
  }
}

export async function rejectKYCAction(userId: string, reason: string) {
  try {
    uuidSchema.parse(userId);
    const adminProfile = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();

    const { error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        kyc_status: 'REJECTED',
        kyc_rejection_reason: reason,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    if (profileErr) throw profileErr;

    // Reconcile store_onboarding_profiles to REJECTED
    try {
      await supabaseAdmin
        .from('store_onboarding_profiles')
        .update({
          onboarding_status: 'REJECTED',
          rejection_reason: reason,
          reviewed_at: new Date().toISOString(),
          reviewed_by: adminProfile.id,
          updated_at: new Date().toISOString()
        })
        .eq('owner_user_id', userId);
    } catch (storeErr) {
      console.warn('[adminActions] Warning updating store_onboarding_profiles:', storeErr);
    }

    // Reset user_type to RENTER on users table
    const { error: userErr } = await supabaseAdmin
      .from('users')
      .update({
        user_type: 'RENTER',
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);

    if (userErr) throw userErr;

    await writeAuditLog(
      supabaseAdmin,
      adminProfile.id,
      adminProfile.email,
      'REJECT_KYC',
      'USER',
      userId,
      `Owner KYC rejected by admin. Reason: ${reason}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] rejectKYCAction failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Rejection failed.' };
  }
}


