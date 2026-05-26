// src/lib/auth.ts
import { cache } from 'react';
import { cookies } from 'next/headers';
import { Profile, UserRole } from '@/types';
import { createClient } from '@supabase/supabase-js';

/**
 * LIGHTWEIGHT: Server-side user authentication.
 * Fetches only core authentication, profile details, and KYC status.
 * Used by layouts and navbar checks to avoid heavy database join overhead.
 */
export const getCurrentUser = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) return null;

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    
    if (!supabaseUrl || !supabaseAnonKey) {
      console.warn('[getCurrentUser] Supabase env vars missing');
      return null;
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    });

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      console.warn('[getCurrentUser] authError or no user:', authError?.message);
      return null;
    }

    // Direct, highly optimized single-relation database fetch
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('*, user_profiles(*)')
      .eq('id', user.id)
      .single();

    if (userError || !userData) {
      console.warn('[getCurrentUser] userError or no user data:', userError?.message);
      return null;
    }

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
      isVerified:      profileDetails.is_verified || false,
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
    console.error('[getCurrentUser] Error:', error);
    return null;
  }
});

/**
 * FULL FETCH: Retrieves complete profile including subscriptions and configurations.
 * Used on dashboard pages and panels where billing and owner operations are rendered.
 */
export const getCurrentUserFull = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) return null;

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    
    if (!supabaseUrl || !supabaseAnonKey) {
      return null;
    }

    const supabase = createClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    });

    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) return null;

    // Full 4-table database join (used only on dedicated dynamic dashboard entry points)
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select(`
        id, full_name, email, phone, user_type, is_active, created_at, updated_at,
        user_profiles (kyc_status, is_verified, profile_picture, address, city, state, pincode),
        user_subscriptions (plan_type, payment_status, expiry_date),
        user_settings (auto_approve_bookings)
      `)
      .eq('id', user.id)
      .single();

    if (userError || !userData) return null;

    const rawType: string = userData.user_type || 'RENTER';
    const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};
    const subDetails = (userData.user_subscriptions && Array.isArray(userData.user_subscriptions) ? userData.user_subscriptions[0] : userData.user_subscriptions) || null;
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
      isVerified:      profileDetails.is_verified || false,
      profilePicture:  profileDetails.profile_picture || '',
      avatarUrl:       profileDetails.profile_picture || '', // Compatibility mapping
      address:         profileDetails.address || '',
      city:            profileDetails.city || '',
      state:           profileDetails.state || '',
      pincode:         profileDetails.pincode || '',
      createdAt:       userData.created_at || new Date().toISOString(),
      updatedAt:       userData.updated_at || new Date().toISOString(),
      subscriptionStatus: subDetails?.payment_status || 'NONE',
      planType:           subDetails?.plan_type || undefined,
      subscriptionExpiry: subDetails?.expiry_date || undefined,
      autoApproveBookings: settingsDetails?.auto_approve_bookings || false,
    };
  } catch (error) {
    console.error('[getCurrentUserFull] Error:', error);
    return null;
  }
});
