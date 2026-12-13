'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { normalizeAndValidatePhone } from '@/lib/phone';
import type { Profile, UserRole } from '@/types';

const StoreUpdateSchema = z.object({
  storeName: z.string().trim().min(2, 'Store name must be at least 2 characters').max(150),
  storePhone: z.string().trim().min(10, 'Store phone must be a valid 10-digit Indian number').max(20),
  storeEmail: z.string().trim().email('Please provide a valid store email address').max(150),
  storeType: z.string().trim().min(2).max(60).optional(),
});

const UpdateProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
  full_name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120).optional(),
  phone: z.string().trim().max(25).optional().nullable(),
  dateOfBirth: z
    .string()
    .trim()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Date of birth must be YYYY-MM-DD')
    .optional()
    .nullable(),
  profilePicture: z.string().trim().max(1000).optional().nullable(),
  profile_picture: z.string().trim().max(1000).optional().nullable(),
  address: z.string().trim().max(500).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  pincode: z.string().trim().max(20).optional().nullable(),
  postal_code: z.string().trim().max(20).optional().nullable(),
  formatted_address: z.string().trim().max(500).optional().nullable(),
  place_id: z.string().trim().max(255).optional().nullable(),
  latitude: z.number().finite().min(-90).max(90).optional().nullable(),
  longitude: z.number().finite().min(-180).max(180).optional().nullable(),
  locality: z.string().trim().max(150).optional().nullable(),
  landmark: z.string().trim().max(250).optional().nullable(),
  building: z.string().trim().max(150).optional().nullable(),
  building_name: z.string().trim().max(150).optional().nullable(),
  unit_number: z.string().trim().max(60).optional().nullable(),
  address_source: z.string().trim().max(40).optional().nullable(),
  trust_level: z.string().trim().max(40).optional().nullable(),
  accuracy_meters: z.number().finite().min(0).max(100000).optional().nullable(),
  is_address_verified: z.boolean().optional(),
  store: StoreUpdateSchema.optional(),
});

export type UpdateProfileInput = z.infer<typeof UpdateProfileSchema>;

export interface UpdateProfileResult {
  success: boolean;
  profile?: Profile;
  error?: string;
}

function mapFreshUserToProfile(data: any): Profile {
  const rawType: string = data.user_type || 'RENTER';
  const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
  const profileDetails =
    (data.user_profiles && Array.isArray(data.user_profiles) ? data.user_profiles[0] : data.user_profiles) || {};
  const kycStatus = profileDetails.kyc_status || 'PENDING';

  return {
    id: String(data.id),
    fullName: data.full_name || 'GoRentls User',
    email: data.email || '',
    phone: data.phone || '',
    role: userType,
    userType,
    kycStatus,
    isActive: data.is_active !== false,
    isVerified: kycStatus === 'APPROVED',
    profilePicture: profileDetails.profile_picture || '',
    avatarUrl: profileDetails.profile_picture || '',
    address: profileDetails.address || '',
    city: profileDetails.city || '',
    state: profileDetails.state || '',
    pincode: profileDetails.pincode || '',
    postal_code: profileDetails.postal_code || profileDetails.pincode || '',
    formatted_address: profileDetails.formatted_address || '',
    place_id: profileDetails.place_id || '',
    latitude:
      profileDetails.latitude !== undefined && profileDetails.latitude !== null
        ? Number(profileDetails.latitude)
        : null,
    longitude:
      profileDetails.longitude !== undefined && profileDetails.longitude !== null
        ? Number(profileDetails.longitude)
        : null,
    locality: profileDetails.locality || '',
    unit_number: profileDetails.unit_number || '',
    building_name: profileDetails.building_name || '',
    landmark: profileDetails.landmark || '',
    address_source: profileDetails.address_source || 'manual',
    trust_level: profileDetails.trust_level || 'UNVERIFIED',
    accuracy_meters:
      profileDetails.accuracy_meters !== undefined && profileDetails.accuracy_meters !== null
        ? Number(profileDetails.accuracy_meters)
        : null,
    is_address_verified: profileDetails.is_address_verified === true,
    address_verified_at: profileDetails.address_verified_at ?? null,
    dateOfBirth: profileDetails.date_of_birth || '',
    createdAt: data.created_at || new Date().toISOString(),
    updatedAt: data.updated_at || new Date().toISOString(),
  } as Profile;
}

export async function updateProfileAction(rawInput: Record<string, unknown>): Promise<UpdateProfileResult> {
  try {
    // 1. Authenticate caller strictly via getCurrentUser() (supports gorentals_token + @supabase/ssr & checks is_active)
    const currentUser = await getCurrentUser();
    if (!currentUser || !currentUser.id || currentUser.isActive === false) {
      return { success: false, error: 'Authentication required. Please sign in again.' };
    }

    // 2. Validate role before allowing store mutations
    const isOwnerOrAdmin = ['OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(currentUser.role);
    if (rawInput && typeof rawInput === 'object' && 'store' in rawInput && rawInput.store !== undefined && !isOwnerOrAdmin) {
      return { success: false, error: 'Forbidden: Only owners or administrators can update store details.' };
    }

    // 3. Validate input schema
    const parsed = UpdateProfileSchema.safeParse(rawInput);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid profile data provided.',
      };
    }

    const input = parsed.data;
    const nowIso = new Date().toISOString();
    const supabaseAdmin = getSupabaseAdminClient();

    // 4. Prepare public.users fields
    const userFields: Record<string, unknown> = {};
    const resolvedName = input.fullName ?? input.full_name;
    if (resolvedName !== undefined) {
      userFields.full_name = resolvedName;
    }

    if (input.phone !== undefined) {
      if (input.phone && input.phone.trim().length > 0) {
        userFields.phone = normalizeAndValidatePhone(input.phone);
      } else {
        userFields.phone = null;
      }
    } else if (input.store?.storePhone && input.store.storePhone.trim().length > 0) {
      userFields.phone = normalizeAndValidatePhone(input.store.storePhone);
    }

    // 5. Prepare public.user_profiles fields
    const profileFields: Record<string, unknown> = {};
    const resolvedPicture = input.profilePicture ?? input.profile_picture;
    if (resolvedPicture !== undefined) profileFields.profile_picture = resolvedPicture || null;
    if (input.dateOfBirth !== undefined) profileFields.date_of_birth = input.dateOfBirth || null;
    if (input.address !== undefined) profileFields.address = input.address || null;
    if (input.city !== undefined) profileFields.city = input.city || null;
    if (input.state !== undefined) profileFields.state = input.state || null;

    const resolvedPostal = input.pincode ?? input.postal_code;
    if (resolvedPostal !== undefined) {
      profileFields.pincode = resolvedPostal || null;
      profileFields.postal_code = resolvedPostal || null;
    }

    if (input.formatted_address !== undefined) profileFields.formatted_address = input.formatted_address || null;
    if (input.place_id !== undefined) profileFields.place_id = input.place_id || null;
    if (input.latitude !== undefined) profileFields.latitude = input.latitude;
    if (input.longitude !== undefined) profileFields.longitude = input.longitude;
    if (input.locality !== undefined) profileFields.locality = input.locality || null;
    if (input.landmark !== undefined) profileFields.landmark = input.landmark || null;

    const resolvedBuilding = input.building_name ?? input.building;
    if (resolvedBuilding !== undefined) profileFields.building_name = resolvedBuilding || null;
    if (input.unit_number !== undefined) profileFields.unit_number = input.unit_number || null;
    if (input.address_source !== undefined) profileFields.address_source = input.address_source || 'manual';
    if (input.trust_level !== undefined) profileFields.trust_level = input.trust_level || 'UNVERIFIED';
    if (input.accuracy_meters !== undefined) profileFields.accuracy_meters = input.accuracy_meters;
    if (input.is_address_verified !== undefined) {
      profileFields.is_address_verified = input.is_address_verified;
      profileFields.address_verified_at = input.is_address_verified ? nowIso : null;
    }

    // 6. Execute users update if fields changed
    if (Object.keys(userFields).length > 0) {
      userFields.updated_at = nowIso;
      const { error: userErr } = await supabaseAdmin
        .from('users')
        .update(userFields)
        .eq('id', currentUser.id);
      if (userErr) {
        console.error('[updateProfileAction] users update failed:', userErr);
        return { success: false, error: userErr.message || 'Failed to update account details.' };
      }
    }

    // 7. Upsert user_profiles so first-time or protected-column updates succeed reliably
    if (Object.keys(profileFields).length > 0) {
      const { error: profErr } = await supabaseAdmin
        .from('user_profiles')
        .upsert(
          {
            user_id: currentUser.id,
            ...profileFields,
            updated_at: nowIso,
          },
          { onConflict: 'user_id' }
        );
      if (profErr) {
        console.error('[updateProfileAction] user_profiles upsert failed:', profErr);
        return { success: false, error: profErr.message || 'Failed to save profile details.' };
      }
    }

    // 8. Sync owner_kyc_applications, store_onboarding_profiles & owner_accounts for owners/admins
    if (isOwnerOrAdmin) {
      const normalizedStorePhone = input.store?.storePhone
        ? normalizeAndValidatePhone(input.store.storePhone)
        : typeof userFields.phone === 'string'
        ? userFields.phone
        : undefined;

      // 8a. Sync owner_kyc_applications if store, phone, or address fields changed
      const { data: existingKyc, error: kycLookupErr } = await supabaseAdmin
        .from('owner_kyc_applications')
        .select('id')
        .eq('user_id', currentUser.id)
        .maybeSingle();

      if (kycLookupErr) {
        console.error('[updateProfileAction] owner_kyc_applications lookup failed:', kycLookupErr);
        return { success: false, error: kycLookupErr.message || 'Failed to lookup store KYC record.' };
      }

      if (existingKyc?.id) {
        const kycUpdate: Record<string, unknown> = { updated_at: nowIso };
        if (input.store) {
          kycUpdate.store_name = input.store.storeName;
          kycUpdate.store_email = input.store.storeEmail;
          if (input.store.storeType) kycUpdate.store_type = input.store.storeType;
        }
        if (normalizedStorePhone !== undefined) kycUpdate.store_phone = normalizedStorePhone;
        if (input.address && input.address.trim()) kycUpdate.store_address_line1 = input.address.trim();
        if (input.city && input.city.trim()) kycUpdate.store_city = input.city.trim();
        if (input.state && input.state.trim()) kycUpdate.store_state = input.state.trim();
        if (resolvedPostal && resolvedPostal.trim()) kycUpdate.store_pincode = resolvedPostal.trim();
        if (input.formatted_address !== undefined) kycUpdate.formatted_address = input.formatted_address || null;
        if (input.place_id !== undefined) kycUpdate.place_id = input.place_id || null;
        if (input.latitude !== undefined) kycUpdate.latitude = input.latitude;
        if (input.longitude !== undefined) kycUpdate.longitude = input.longitude;
        if (input.locality !== undefined) kycUpdate.locality = input.locality || null;
        if (input.landmark !== undefined) kycUpdate.landmark = input.landmark || null;
        if (resolvedBuilding !== undefined) kycUpdate.building_name = resolvedBuilding || null;
        if (input.address_source !== undefined) kycUpdate.address_source = input.address_source || 'manual';
        if (input.is_address_verified !== undefined) {
          kycUpdate.is_address_verified = input.is_address_verified;
          kycUpdate.address_verified_at = input.is_address_verified ? nowIso : null;
        }

        if (Object.keys(kycUpdate).length > 1) {
          const { error: kycUpdateErr } = await supabaseAdmin
            .from('owner_kyc_applications')
            .update(kycUpdate)
            .eq('user_id', currentUser.id);
          if (kycUpdateErr) {
            console.error('[updateProfileAction] owner_kyc_applications update failed:', kycUpdateErr);
            return { success: false, error: kycUpdateErr.message || 'Failed to sync store KYC record.' };
          }
        }
      }

      // 8b. Sync store_onboarding_profiles
      const hasValidPincode = Boolean(resolvedPostal && /^[1-9][0-9]{5}$/.test(resolvedPostal));
      if (input.store || input.city || hasValidPincode) {
        const { data: existingStore, error: storeLookupErr } = await supabaseAdmin
          .from('store_onboarding_profiles')
          .select('store_id')
          .eq('owner_user_id', currentUser.id)
          .maybeSingle();

        if (storeLookupErr) {
          console.error('[updateProfileAction] store_onboarding_profiles lookup failed:', storeLookupErr);
          return { success: false, error: storeLookupErr.message || 'Failed to lookup public store profile.' };
        }

        if (existingStore?.store_id) {
          const storeUpdate: Record<string, unknown> = { updated_at: nowIso };
          if (input.store?.storeName) storeUpdate.store_display_name = input.store.storeName;
          if (input.city) storeUpdate.city = input.city;
          if (hasValidPincode) storeUpdate.pincode = resolvedPostal;

          if (Object.keys(storeUpdate).length > 1) {
            const { error: storeUpdateErr } = await supabaseAdmin
              .from('store_onboarding_profiles')
              .update(storeUpdate)
              .eq('owner_user_id', currentUser.id);
            if (storeUpdateErr) {
              console.error('[updateProfileAction] store_onboarding_profiles update failed:', storeUpdateErr);
              return { success: false, error: storeUpdateErr.message || 'Failed to sync public store directory.' };
            }
          }
        }
      }

      // 8c. Sync owner_accounts (keeps /admin/compliance up to date)
      const ownerAccUpdate: Record<string, unknown> = { updated_at: nowIso };
      if (resolvedName !== undefined) ownerAccUpdate.legal_name = resolvedName;
      if (input.store?.storeName) ownerAccUpdate.trade_name = input.store.storeName;
      if (normalizedStorePhone !== undefined) ownerAccUpdate.phone = normalizedStorePhone;
      if (input.store?.storeEmail) ownerAccUpdate.email = input.store.storeEmail;

      if (Object.keys(ownerAccUpdate).length > 1) {
        const { error: ownerAccErr } = await supabaseAdmin
          .from('owner_accounts')
          .update(ownerAccUpdate)
          .eq('user_id', currentUser.id);
        if (ownerAccErr) {
          console.warn('[updateProfileAction] owner_accounts sync warning:', ownerAccErr.message);
        }
      }
    }

    // 9. Re-fetch authoritative profile
    const { data: freshUser, error: freshErr } = await supabaseAdmin
      .from('users')
      .select('id, email, phone, full_name, user_type, is_active, created_at, updated_at, user_profiles(*)')
      .eq('id', currentUser.id)
      .single();

    if (freshErr || !freshUser) {
      console.error('[updateProfileAction] Fresh profile reload failed:', freshErr);
      return { success: false, error: freshErr?.message || 'Profile saved, but failed to reload updated record.' };
    }

    try {
      revalidatePath('/dashboard/profile');
      revalidatePath('/owner/profile');
      revalidatePath('/dashboard');
      revalidatePath('/owner');
      revalidatePath('/stores');
      revalidatePath('/admin');
      revalidatePath('/admin/kyc-stores');
      revalidatePath('/admin/kyc-review');
      revalidatePath('/admin/compliance');
    } catch {
      // Non-blocking in test environments
    }

    return {
      success: true,
      profile: mapFreshUserToProfile(freshUser),
    };
  } catch (err: any) {
    console.error('[updateProfileAction] Unexpected error:', err);
    return {
      success: false,
      error: err?.message || 'Failed to save profile changes.',
    };
  }
}
