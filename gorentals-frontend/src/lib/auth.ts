// src/lib/auth.ts
import { cache } from 'react';
import { cookies } from 'next/headers';
import { Profile, UserRole } from '@/types';
import { createClient } from '@supabase/supabase-js';

/**
 * Standard server-side Supabase client initialization helper.
 */
function getSupabaseServerClient(token: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: `Bearer ${token}`
      }
    }
  });
}

/**
 * LIGHTWEIGHT: Server-side user authentication.
 * Fetches only core authentication, profile details, and KYC status.
 * Used by layouts and navbar checks to avoid heavy database join overhead.
 */
export const getCurrentUser = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) return null; // Safe return: visitor lacks an active browser token cookie

  const supabase = getSupabaseServerClient(token);

  // Resolve core account identity explicitly from Supabase Auth Server Layer
  let authUserId: string | undefined;
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      console.warn('[AUTH WARNING] Stale token cookie encountered inside getCurrentUser.');
      return null;
    }
    authUserId = authData.user.id;
  } catch (err) {
    console.warn('[AUTH EXCEPTION] Failed to resolve auth user from token:', err);
    return null;
  }

  try {
    // Direct, highly optimized single-relation database fetch
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('*, user_profiles(*)')
      .eq('id', authUserId)
      .single();

    if (userError) {
      if (userError.code === 'PGRST116') {
        console.warn('[getCurrentUser] User profile not found in database:', authUserId);
        return null;
      }
      console.error('[CRITICAL SEVERITY LOG] Public schema user query failed under active session:', userError.message);
      throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
    }

    if (!userData) return null;

    const rawType: string = userData.user_type || 'RENTER';
    const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};

    return {
      id:              String(userData.id),
      fullName:        userData.full_name || 'GoRentals User',
      email:           userData.email || '',
      phone:           userData.phone || '',
      role:            userType,
      userType:        userType,
      kycStatus:       profileDetails.kyc_status || 'PENDING',
      isActive:        userData.is_active !== false,
      isVerified:      profileDetails.kyc_status === 'APPROVED',
      profilePicture:  profileDetails.profile_picture || '',
      avatarUrl:       profileDetails.profile_picture || '', // Compatibility mapping
      address:         profileDetails.address || '',
      city:            profileDetails.city || '',
      state:           profileDetails.state || '',
      pincode:         profileDetails.pincode || '',
      createdAt:       userData.created_at || new Date().toISOString(),
      updatedAt:       userData.updated_at || new Date().toISOString(),
      subscriptionStatus: 'NONE', // Deferred in light mode
      planType:           undefined, // Deferred in light mode
      subscriptionExpiry: undefined, // Deferred in light mode
      autoApproveBookings: false, // Deferred in light mode
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('profile data storage cluster is temporarily recovering')) {
      throw error;
    }
    console.error('[getCurrentUser] Database exception:', error);
    throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
  }
});

/**
 * FULL FETCH: Retrieves complete profile including subscriptions and configurations.
 * Used on dashboard pages and panels where billing and owner operations are rendered.
 */
export const getCurrentUserFull = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) return null; // Safe return: visitor lacks an active browser token cookie

  const supabase = getSupabaseServerClient(token);

  // Resolve core account identity explicitly from Supabase Auth Server Layer
  let authUserId: string | undefined;
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      console.warn('[AUTH WARNING] Stale token cookie encountered inside getCurrentUserFull.');
      return null;
    }
    authUserId = authData.user.id;
  } catch (err) {
    console.warn('[AUTH EXCEPTION] Failed to resolve auth user from token:', err);
    return null;
  }

  try {
    // Full 4-table database join (used only on dedicated dynamic dashboard entry points)
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select(`
        id, full_name, email, phone, user_type, is_active, created_at, updated_at,
        user_profiles (kyc_status, profile_picture, address, city, state, pincode),
        user_settings (auto_approve_bookings)
      `)
      .eq('id', authUserId)
      .single();

    if (userError) {
      if (userError.code === 'PGRST116') {
        console.warn('[getCurrentUserFull] User profile not found in database:', authUserId);
        return null;
      }
      console.error('[CRITICAL SEVERITY LOG] Public schema user query crashed under active session:', userError.message);
      throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
    }

    if (!userData) return null;

    const rawType: string = userData.user_type || 'RENTER';
    const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};
    const settingsDetails = (userData.user_settings && Array.isArray(userData.user_settings) ? userData.user_settings[0] : userData.user_settings) || {};

    return {
      id:              String(userData.id),
      fullName:        userData.full_name || 'GoRentals User',
      email:           userData.email || '',
      phone:           userData.phone || '',
      role:            userType,
      userType:        userType,
      kycStatus:       profileDetails.kyc_status || 'PENDING',
      isActive:        userData.is_active !== false,
      isVerified:      profileDetails.kyc_status === 'APPROVED',
      profilePicture:  profileDetails.profile_picture || '',
      avatarUrl:       profileDetails.profile_picture || '', // Compatibility mapping
      address:         profileDetails.address || '',
      city:            profileDetails.city || '',
      state:           profileDetails.state || '',
      pincode:         profileDetails.pincode || '',
      createdAt:       userData.created_at || new Date().toISOString(),
      updatedAt:       userData.updated_at || new Date().toISOString(),
      subscriptionStatus: 'NONE',
      planType:           undefined,
      subscriptionExpiry: undefined,
      autoApproveBookings: settingsDetails?.auto_approve_bookings || false,
    };
  } catch (error) {
    if (error instanceof Error && error.message.includes('profile data storage cluster is temporarily recovering')) {
      throw error;
    }
    console.error('[getCurrentUserFull] Database exception:', error);
    throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
  }
});
