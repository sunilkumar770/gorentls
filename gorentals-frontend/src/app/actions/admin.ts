// src/app/actions/admin.ts
// Production-ready, admin-RLS-compliant, TypeScript-strict
// Secure Server Actions for Admin Console mutations

'use server';

import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import {
  approveOwnerKyc,
  approveRenterKyc,
  rejectOwnerKyc,
  requestOwnerKycChanges,
} from '@/services/adminKycOrchestrator';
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

async function resolveStoreOwnerUserId(
  supabaseAdmin: ReturnType<typeof getSupabaseAdminClient>,
  idOrOwnerUserId: string
): Promise<string> {
  const validId = uuidSchema.parse(idOrOwnerUserId.trim());

  const { data: byApp, error: byAppErr } = await supabaseAdmin
    .from('owner_kyc_applications')
    .select('user_id')
    .eq('id', validId)
    .maybeSingle();
  if (byAppErr) throw byAppErr;

  let candidateUserId = validId;
  if (byApp?.user_id) {
    candidateUserId = byApp.user_id;
  } else {
    const { data: byStore, error: byStoreErr } = await supabaseAdmin
      .from('store_onboarding_profiles')
      .select('owner_user_id')
      .eq('store_id', validId)
      .maybeSingle();
    if (byStoreErr) throw byStoreErr;
    if (byStore?.owner_user_id) {
      candidateUserId = byStore.owner_user_id;
    }
  }

  const { data: verifiedUser, error: verifiedUserErr } = await supabaseAdmin
    .from('users')
    .select('id')
    .eq('id', candidateUserId)
    .maybeSingle();
  if (verifiedUserErr) throw verifiedUserErr;
  if (!verifiedUser?.id) {
    throw new Error('Store owner user record not found.');
  }

  return verifiedUser.id;
}

export async function verifyUserKYCAction(userId: string) {
  try {
    const adminProfile = await assertAdmin();
    uuidSchema.parse(userId);
    const supabaseAdmin = getSupabaseAdminClient();
    const actor = { id: adminProfile.id, email: adminProfile.email };

    const [
      { data: targetUser, error: userErr },
      { data: ownerKyc, error: ownerKycErr },
      { data: storeProfile, error: storeProfileErr },
    ] = await Promise.all([
      supabaseAdmin.from('users').select('user_type').eq('id', userId).maybeSingle(),
      supabaseAdmin.from('owner_kyc_applications').select('id').eq('user_id', userId).maybeSingle(),
      supabaseAdmin.from('store_onboarding_profiles').select('store_id').eq('owner_user_id', userId).maybeSingle(),
    ]);
    if (userErr) throw userErr;
    if (ownerKycErr) throw ownerKycErr;
    if (storeProfileErr) throw storeProfileErr;

    if (!targetUser) {
      return { error: 'User not found.' };
    }

    const normalizedRole = String(targetUser.user_type || '').replace(/^ROLE_/, '').toUpperCase();
    if (normalizedRole === 'OWNER' || Boolean(ownerKyc?.id || storeProfile?.store_id)) {
      return await approveOwnerKyc(userId, actor);
    }
    return await approveRenterKyc(userId, actor);
  } catch (err: any) {
    console.error(`[adminActions] verifyUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Verification failed.' };
  }
}

export async function verifyRenterKYCAction(userId: string) {
  try {
    const adminProfile = await assertAdmin();
    return await approveRenterKyc(userId, { id: adminProfile.id, email: adminProfile.email });
  } catch (err: any) {
    console.error(`[adminActions] verifyRenterKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Renter verification failed.' };
  }
}

export async function approveStoreKYCAction(storeOrAppOrOwnerId: string) {
  try {
    const adminProfile = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();
    const ownerUserId = await resolveStoreOwnerUserId(supabaseAdmin, storeOrAppOrOwnerId);
    return await approveOwnerKyc(ownerUserId, { id: adminProfile.id, email: adminProfile.email });
  } catch (err: any) {
    console.error(`[adminActions] approveStoreKYCAction failed:`, err.message || err);
    return { error: err.message || 'Store KYC approval failed.' };
  }
}

export async function rejectStoreKYCAction(storeOrAppOrOwnerId: string, reason: string) {
  try {
    const adminProfile = await assertAdmin();
    const supabaseAdmin = getSupabaseAdminClient();
    const ownerUserId = await resolveStoreOwnerUserId(supabaseAdmin, storeOrAppOrOwnerId);
    return await rejectOwnerKyc(ownerUserId, reason, { id: adminProfile.id, email: adminProfile.email });
  } catch (err: any) {
    console.error(`[adminActions] rejectStoreKYCAction failed:`, err.message || err);
    return { error: err.message || 'Store KYC rejection failed.' };
  }
}

export async function rejectUserKYCAction(userId: string, reason: string) {
  try {
    const adminProfile = await assertAdmin();
    return await rejectOwnerKyc(userId, reason, {
      id: adminProfile.id,
      email: adminProfile.email,
    });
  } catch (err: any) {
    console.error(`[adminActions] rejectUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Rejection failed.' };
  }
}

export async function requestChangesKYCAction(storeId: string, adminNotes: string) {
  try {
    const adminProfile = await assertAdmin();
    return await requestOwnerKycChanges(storeId, adminNotes, {
      id: adminProfile.id,
      email: adminProfile.email,
    });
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
        status: 'draft',
        is_published: false,
        is_available: false,
        is_bookable: false,
        updated_at: nowIso,
      })
      .eq('owner_id', userId);

    if (listingErr) {
      throw new Error(`User suspended, but failed to unpublish owned listings: ${listingErr.message}`);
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
      throw new Error(`User reactivated in DB, but failed to clear Auth ban: ${unbanErr.message}`);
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
    const adminProfile = await assertAdmin();
    uuidSchema.parse(listingId);

    const supabaseAdmin = getSupabaseAdminClient();

    // Compliance Gate & Category Evaluation
    const { data: listingData, error: listingFetchErr } = await supabaseAdmin
      .from('listings')
      .select('owner_id, state, location, category, seating_capacity, driver_option, permit_type')
      .eq('id', listingId)
      .maybeSingle();

    if (listingFetchErr) throw listingFetchErr;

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

    const SEAT_BOUNDS: Record<string, [number, number]> = {
      bikes: [1, 2],
      cars: [4, 8],
      vans: [9, 11],
      tempo_travellers: [12, 26],
      mini_buses: [27, 35],
      buses: [36, 60],
    };
    const [minSeats, maxSeats] = SEAT_BOUNDS[normalizedCategory];
    const seatCap = listingData.seating_capacity;
    if (
      typeof seatCap !== 'number' ||
      !Number.isInteger(seatCap) ||
      seatCap < minSeats ||
      seatCap > maxSeats
    ) {
      return {
        error: `Listing seating capacity must be an integer between ${minSeats} and ${maxSeats} for '${normalizedCategory}'.`,
      };
    }

    const driverOpt = String(listingData.driver_option || '').trim();
    const VALID_DRIVER_OPTIONS = new Set(['self_drive', 'with_driver', 'both']);
    if (!VALID_DRIVER_OPTIONS.has(driverOpt)) {
      return {
        error: `Listing driver_option must be set to self_drive, with_driver, or both before approval.`,
      };
    }
    if (normalizedCategory === 'bikes' && driverOpt !== 'self_drive') {
      return {
        error: `Bikes only permit driver_option 'self_drive'.`,
      };
    }
    if (
      ['tempo_travellers', 'mini_buses', 'buses'].includes(normalizedCategory) &&
      driverOpt !== 'with_driver'
    ) {
      return {
        error: `Category '${normalizedCategory}' requires driver_option 'with_driver'.`,
      };
    }

    if (driverOpt !== 'self_drive') {
      const VALID_PERMITS = new Set([
        'ALL_INDIA_TOURIST_PERMIT',
        'CONTRACT_CARRIAGE',
        'STATE_PERMIT',
      ]);
      const permitType = String(listingData.permit_type || '').trim();
      if (!VALID_PERMITS.has(permitType)) {
        return {
          error: `Commercial chauffeured listings require a valid commercial passenger permit (ALL_INDIA_TOURIST_PERMIT, CONTRACT_CARRIAGE, or STATE_PERMIT).`,
        };
      }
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
    const adminProfile = await assertAdmin();
    uuidSchema.parse(listingId);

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
          status: 'draft',
          is_published: false,
          is_available: false,
          is_bookable: false,
          updated_at: nowIso,
        })
        .eq('owner_id', userId);

      if (unpubErr) {
        throw new Error(`User deactivated, but failed to unpublish owned listings: ${unpubErr.message}`);
      }
    }

    // 4. Ban Supabase Auth identity so existing/future sessions cannot authenticate
    const { error: authBanErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
      ban_duration: '876000h',
    });
    if (authBanErr) {
      throw new Error(`User deactivated, but failed to ban Auth identity: ${authBanErr.message}`);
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
    const admin = await assertAdmin();
    uuidSchema.parse(payoutId);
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
    uuidSchema.parse(payoutId);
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
    uuidSchema.parse(payoutId);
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
      // Always roll back CAS lock so the payout is never wedged in PROCESSING
      const { error: rollbackErr } = await supabaseAdmin
        .from('payouts')
        .update({
          status: previousStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', payoutId)
        .eq('status', 'PROCESSING');

      if (rollbackErr) {
        console.error(`[adminActions] CRITICAL: Failed to roll back payout ${payoutId} from PROCESSING:`, rollbackErr);
      }
      throw rpcErr;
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
    const admin = await assertAdmin();
    uuidSchema.parse(payoutId);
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
    uuidSchema.parse(accountId);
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
    uuidSchema.parse(accountId);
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
    uuidSchema.parse(accountId);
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
    uuidSchema.parse(accountId);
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

    // Ledger imbalances computed directly from ledger_transactions below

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

// Direct ledger imbalance computation (computes per-booking DEBIT/CREDIT net deltas)
async function ledgerImbalancesResPromiseFallback(supabaseAdmin: any): Promise<number> {
  try {
    const { data, error } = await supabaseAdmin
      .from('ledger_transactions')
      .select('booking_id, direction, amount');

    if (error) throw error;
    if (!data) return 0;

    const balances: Record<string, number> = {};
    data.forEach((tx: any) => {
      const amt = Number(tx.amount);
      const mult = tx.direction === 'DEBIT' ? 1 : -1;
      balances[tx.booking_id] = (balances[tx.booking_id] || 0) + amt * mult;
    });

    let imbalanceCount = 0;
    Object.values(balances).forEach((bal) => {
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

    if (bookingId) {
      uuidSchema.parse(bookingId);

      const { data, error } = await supabaseAdmin
        .from('ledger_transactions')
        .select('booking_id, direction, amount')
        .eq('booking_id', bookingId);

      if (error) {
        console.error('[auditLedgerAction] Database query error:', error);
        return { error: error.message || 'Failed to query ledger transactions' };
      }

      if (!data || data.length === 0) {
        return { success: true, balanced: true, totalCredits: 0, totalDebits: 0, imbalanceCount: 0 };
      }

      let totalCreditsPaise = 0;
      let totalDebitsPaise = 0;

      for (const tx of data as Array<{ direction: string; amount: number | string }>) {
        const paise = Math.round((Number(tx.amount) || 0) * 100);
        if (tx.direction === 'DEBIT') {
          totalDebitsPaise += paise;
        } else if (tx.direction === 'CREDIT') {
          totalCreditsPaise += paise;
        } else {
          return { error: `Invalid ledger direction: ${String(tx.direction)}` };
        }
      }

      const totalCredits = totalCreditsPaise / 100;
      const totalDebits = totalDebitsPaise / 100;

      if (totalCreditsPaise !== totalDebitsPaise) {
        console.error(
          `[auditLedgerAction] Fail closed: Ledger imbalance for booking ${bookingId}. Credits=${totalCredits}, Debits=${totalDebits}`
        );
        return {
          error: 'Ledger Imbalance Detected',
          imbalanceCount: 1,
          totalCredits,
          totalDebits,
        };
      }

      return {
        success: true,
        balanced: true,
        totalCredits,
        totalDebits,
        imbalanceCount: 0,
      };
    }

    // Global audit: execute in Postgres via check_ledger_imbalances() RPC (exact NUMERIC, no 1,000-row cap)
    const { data: imbalances, error: rpcErr } = await supabaseAdmin.rpc('check_ledger_imbalances');
    if (rpcErr) {
      console.error('[auditLedgerAction] check_ledger_imbalances RPC error:', rpcErr);
      return { error: rpcErr.message || 'Failed to execute global ledger audit RPC' };
    }

    const imbalanceRows = Array.isArray(imbalances) ? imbalances : [];
    if (imbalanceRows.length > 0) {
      console.error(`[auditLedgerAction] Fail closed: ${imbalanceRows.length} imbalanced booking(s) detected.`);
      return {
        error: 'Ledger Imbalance Detected',
        imbalanceCount: imbalanceRows.length,
        imbalancedBookings: imbalanceRows,
      };
    }

    return {
      success: true,
      balanced: true,
      imbalanceCount: 0,
    };
  } catch (err: any) {
    console.error('[auditLedgerAction] Unexpected failure:', err);
    return { error: err.message || 'Ledger audit failure' };
  }
}

export async function approveKYCAction(userId: string) {
  try {
    const adminProfile = await assertAdmin();
    return await approveOwnerKyc(userId, {
      id: adminProfile.id,
      email: adminProfile.email,
    });
  } catch (err: any) {
    console.error(`[adminActions] approveKYCAction failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Approval failed.' };
  }
}

export async function rejectKYCAction(userId: string, reason: string) {
  try {
    const adminProfile = await assertAdmin();
    return await rejectOwnerKyc(userId, reason, {
      id: adminProfile.id,
      email: adminProfile.email,
    });
  } catch (err: any) {
    console.error(`[adminActions] rejectKYCAction failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Rejection failed.' };
  }
}

const resolveDisputeSchema = z.object({
  disputeId: uuidSchema,
  resolution: z.enum(['RESOLVED_PAYOUT', 'RESOLVED_REFUND', 'RESOLVED_SPLIT']),
  ownerAmount: z.number().min(0),
  renterAmount: z.number().min(0),
  resolutionNotes: z.string().trim().min(5, 'Resolution notes must be at least 5 characters.'),
});

const disputeFilterSchema = z.enum([
  'ALL',
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_PAYOUT',
  'RESOLVED_REFUND',
  'RESOLVED_SPLIT',
  'REJECTED',
]);

const enquiryFilterSchema = z.enum(['ALL', 'PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED']);

const enquiryStatusSchema = z.enum(['PENDING', 'CONTACTED', 'CONVERTED', 'REJECTED']);

const ESCROW_STATUS_BY_DISPUTE_RESOLUTION = {
  RESOLVED_REFUND: 'REFUNDED',
  RESOLVED_SPLIT: 'PARTIALLY_REFUNDED',
  RESOLVED_PAYOUT: 'READY_FOR_PAYOUT',
} as const;

export async function adminCancelBookingAction(
  bookingId: string,
  reason: string,
  enqueueRefund = false
) {
  try {
    const admin = await assertAdmin();
    uuidSchema.parse(bookingId);
    const cleanReason = z.string().trim().min(3, 'Cancellation reason is required.').parse(reason);
    const supabaseAdmin = getSupabaseAdminClient();

    const { data: booking, error: fetchErr } = await supabaseAdmin
      .from('bookings')
      .select('id, status, booking_status, total_amount, advance_amount, razorpay_payment_id, payment_status')
      .eq('id', bookingId)
      .single();

    if (fetchErr || !booking) throw new Error('Booking not found.');
    if (booking.status === 'CANCELLED' || booking.status === 'COMPLETED') {
      throw new Error(`Cannot cancel booking in status ${booking.status}.`);
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: cancelErr } = await supabaseAdmin
      .from('bookings')
      .update({
        status: 'CANCELLED',
        booking_status: 'CANCELLED',
        updated_at: nowIso,
      })
      .eq('id', bookingId)
      .neq('status', 'CANCELLED')
      .neq('status', 'COMPLETED')
      .select('id')
      .maybeSingle();

    if (cancelErr) throw cancelErr;
    if (!updated) throw new Error('Booking was already cancelled or completed concurrently.');

    if (enqueueRefund && booking.razorpay_payment_id && booking.payment_status === 'PAID') {
      const refundAmount = Number(booking.advance_amount || booking.total_amount || 0);
      if (refundAmount > 0) {
        const { data: existingRefund, error: lookupErr } = await supabaseAdmin
          .from('refund_outbox')
          .select('id')
          .eq('booking_id', bookingId)
          .eq('payment_id', booking.razorpay_payment_id)
          .limit(1)
          .maybeSingle();

        if (lookupErr) {
          throw new Error(`Booking cancelled, but failed checking existing refund: ${lookupErr.message}`);
        }

        if (!existingRefund) {
          const { error: refErr } = await supabaseAdmin.from('refund_outbox').insert({
            booking_id: bookingId,
            payment_id: booking.razorpay_payment_id,
            amount: refundAmount,
            reason: `ADMIN_CANCEL: ${cleanReason}`,
            status: 'PENDING',
            created_at: nowIso,
          });
          if (refErr) {
            throw new Error(`Booking cancelled, but failed to enqueue refund: ${refErr.message}`);
          }
        }
      }
    }

    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'ADMIN_CANCEL_BOOKING',
      'BOOKING',
      bookingId,
      `Admin cancelled booking (enqueueRefund=${enqueueRefund}). Reason: ${cleanReason}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] adminCancelBooking failed for ${bookingId}:`, err.message || err);
    return { error: err.message || 'Booking cancellation failed.' };
  }
}

export async function resolveDisputeAction(input: z.infer<typeof resolveDisputeSchema>) {
  try {
    const admin = await assertAdmin();
    const parsed = resolveDisputeSchema.parse(input);
    const supabaseAdmin = getSupabaseAdminClient();

    const { data: dispute, error: fetchErr } = await supabaseAdmin
      .from('disputes')
      .select('id, booking_id, status')
      .eq('id', parsed.disputeId)
      .single();

    if (fetchErr || !dispute) throw new Error('Dispute not found.');
    if (dispute.status !== 'OPEN' && dispute.status !== 'UNDER_REVIEW') {
      throw new Error(`Dispute is already ${dispute.status}.`);
    }

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('disputes')
      .update({
        status: parsed.resolution,
        resolved_by: admin.id,
        resolved_at: nowIso,
        owner_amount: parsed.ownerAmount,
        renter_amount: parsed.renterAmount,
        resolution_notes: parsed.resolutionNotes,
        updated_at: nowIso,
      })
      .eq('id', parsed.disputeId)
      .in('status', ['OPEN', 'UNDER_REVIEW'])
      .select('id')
      .maybeSingle();

    if (updateErr) throw updateErr;
    if (!updated) throw new Error('Dispute was already resolved concurrently.');

    const nextEscrowStatus = ESCROW_STATUS_BY_DISPUTE_RESOLUTION[parsed.resolution];

    const { error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .update({ escrow_status: nextEscrowStatus, updated_at: nowIso })
      .eq('id', dispute.booking_id);
    if (bookingErr) {
      throw new Error(`Dispute resolved, but failed to update booking escrow: ${bookingErr.message}`);
    }

    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'RESOLVE_DISPUTE',
      'DISPUTE',
      parsed.disputeId,
      `Resolved dispute as ${parsed.resolution} (owner=₹${parsed.ownerAmount}, renter=₹${parsed.renterAmount}). Notes: ${parsed.resolutionNotes}`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] resolveDispute failed:`, err.message || err);
    return { error: err.message || 'Dispute resolution failed.' };
  }
}

export async function updateBookingEnquiryStatusAction(
  enquiryId: string,
  status: z.infer<typeof enquiryStatusSchema>
) {
  try {
    const admin = await assertAdmin();
    uuidSchema.parse(enquiryId);
    const validStatus = enquiryStatusSchema.parse(status);
    const supabaseAdmin = getSupabaseAdminClient();

    const { error } = await supabaseAdmin
      .from('booking_enquiries')
      .update({
        status: validStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', enquiryId);

    if (error) throw error;

    await writeAuditLog(
      supabaseAdmin,
      admin.id,
      admin.email,
      'UPDATE_ENQUIRY_STATUS',
      'BOOKING_ENQUIRY',
      enquiryId,
      `Updated booking enquiry status to ${validStatus}.`
    );

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] updateBookingEnquiryStatus failed for ${enquiryId}:`, err.message || err);
    return { error: err.message || 'Failed to update enquiry status.' };
  }
}

export async function getAdminDisputesAction(
  page = 0,
  pageSize = 20,
  statusFilter = 'OPEN'
) {
  try {
    await assertAdmin();
    const safePage = Math.max(0, Number.isFinite(page) ? Math.floor(page) : 0);
    const safeSize = Math.min(100, Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : 20));
    const validStatus = disputeFilterSchema.parse(statusFilter);
    const from = safePage * safeSize;
    const to = from + safeSize - 1;

    const supabaseAdmin = getSupabaseAdminClient();
    let query = supabaseAdmin
      .from('disputes')
      .select(
        `
        *,
        booking:bookings(
          id, total_amount, status,
          listings(title, city)
        )
      `,
        { count: 'exact' }
      )
      .order('created_at', { ascending: false })
      .range(from, to);

    if (validStatus !== 'ALL') {
      query = query.eq('status', validStatus);
    }

    const { data, count, error } = await query;
    if (error) throw error;

    const totalElements = count || 0;
    return {
      success: true,
      content: data || [],
      totalElements,
      totalPages: Math.ceil(totalElements / safeSize),
      page: safePage,
      pageSize: safeSize,
    };
  } catch (err: any) {
    console.error('[adminActions] getAdminDisputes failed:', err.message || err);
    return { error: err.message || 'Failed to load disputes.', content: [], totalElements: 0, totalPages: 0 };
  }
}

export async function getAdminEnquiriesAction(
  page = 0,
  pageSize = 20,
  statusFilter = 'PENDING'
) {
  try {
    await assertAdmin();
    const safePage = Math.max(0, Number.isFinite(page) ? Math.floor(page) : 0);
    const safeSize = Math.min(100, Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : 20));
    const validStatus = enquiryFilterSchema.parse(statusFilter);
    const from = safePage * safeSize;
    const to = from + safeSize - 1;

    const supabaseAdmin = getSupabaseAdminClient();
    let query = supabaseAdmin
      .from('booking_enquiries')
      .select(
        `
        *,
        listing:listings(id, title, city)
      `,
        { count: 'exact' }
      )
      .order('created_at', { ascending: false })
      .range(from, to);

    if (validStatus !== 'ALL') {
      query = query.eq('status', validStatus);
    }

    const { data, count, error } = await query;
    if (error) throw error;

    const totalElements = count || 0;
    return {
      success: true,
      content: data || [],
      totalElements,
      totalPages: Math.ceil(totalElements / safeSize),
      page: safePage,
      pageSize: safeSize,
    };
  } catch (err: any) {
    console.error('[adminActions] getAdminEnquiries failed:', err.message || err);
    return { error: err.message || 'Failed to load booking enquiries.', content: [], totalElements: 0, totalPages: 0 };
  }
}


