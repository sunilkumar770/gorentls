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
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

// Helper to assert current user is an authorized admin
async function assertAdmin() {
  const adminProfile = await getCurrentUser();
  if (!adminProfile || adminProfile.role !== 'ADMIN') {
    throw new Error('Unauthorized: Administrative credentials required.');
  }
  return adminProfile;
}

export async function verifyUserKYCAction(userId: string) {
  try {
    await assertAdmin();

    const supabaseAdmin = getSupabaseAdminClient();

    // 1. Approve the KYC store application
    const { error: kycErr } = await supabaseAdmin
      .from('owner_kyc_applications')
      .update({ status: 'APPROVED', updated_at: new Date().toISOString() })
      .eq('user_id', userId);

    if (kycErr) throw kycErr;

    // 2. Mark profile as verified and set KYC status
    const { error: profileErr } = await supabaseAdmin
      .from('user_profiles')
      .update({
        kyc_status: 'APPROVED',
        is_verified: true,
        updated_at: new Date().toISOString()
      })
      .eq('user_id', userId);

    if (profileErr) throw profileErr;

    revalidatePath('/admin');
    return { success: true };
  } catch (err: any) {
    console.error(`[adminActions] verifyUserKYC failed for ${userId}:`, err.message || err);
    return { error: err.message || 'Verification failed.' };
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
      .delete()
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
