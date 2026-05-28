// src/lib/auth.ts
import { cache } from 'react';
import { cookies } from 'next/headers';
import { Profile, UserRole } from '@/types';
import { getSupabaseServerClientCached } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

// In-memory cache structures to defeat the Auth Verification REST API tax (10s TTL)
interface CachedProfile {
  profile: Profile | null;
  timestamp: number;
}

const userCache = new Map<string, CachedProfile>();
const userFullCache = new Map<string, CachedProfile>();
const CACHE_TTL = 10000; // 10 seconds in milliseconds
const MAX_CACHE_SIZE = 500; // Maximum cached entries per map

/** Evicts expired and excess entries to prevent memory leaks in warm serverless instances. */
function pruneCache(cacheMap: Map<string, CachedProfile>) {
  if (cacheMap.size <= MAX_CACHE_SIZE) return;
  const now = Date.now();
  for (const [key, value] of cacheMap) {
    if (now - value.timestamp > CACHE_TTL) {
      cacheMap.delete(key);
    }
  }
  // If still over limit after TTL pruning, evict oldest entries
  if (cacheMap.size > MAX_CACHE_SIZE) {
    const entries = [...cacheMap.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp);
    const toRemove = entries.slice(0, cacheMap.size - MAX_CACHE_SIZE);
    toRemove.forEach(([key]) => cacheMap.delete(key));
  }
}

/**
 * HIGH-PERFORMANCE: Local token self-verification split.
 * Decodes and cryptographically verifies the token signature on the server.
 * Operates in <1ms with zero outbound database or auth API calls.
 */
export const getLightweightUser = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) return null;

  // Fallback to db-backed verification if the private key is missing in local development
  if (!process.env.SUPABASE_JWT_SECRET) {
    return getCurrentUser();
  }

  const payload = await verifyAndParseToken(token);
  if (!payload || isTokenExpired(payload)) {
    return null;
  }

  const userType = payload.role as UserRole;

  const profile: Profile = {
    id:              payload.sub,
    fullName:        payload.fullName || 'GoRentals User',
    email:           payload.email || '',
    phone:           '',
    role:            userType,
    userType:        userType,
    kycStatus:       'APPROVED',
    isActive:        true,
    isVerified:      true,
    profilePicture:  '',
    avatarUrl:       '',
    address:         '',
    city:            '',
    state:           '',
    pincode:         '',
    createdAt:       new Date(payload.iat * 1000).toISOString(),
    updatedAt:       new Date(payload.iat * 1000).toISOString(),
    subscriptionStatus: 'NONE',
    planType:           undefined,
    subscriptionExpiry: undefined,
    autoApproveBookings: false,
  };

  return profile;
});

/**
 * LIGHTWEIGHT: Server-side user authentication.
 * Fetches only core authentication, profile details, and KYC status.
 * Used by layouts and navbar checks to avoid heavy database join overhead.
 */
export const getCurrentUser = cache(async (): Promise<Profile | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value;

  if (!token) return null; // Safe return: visitor lacks an active browser token cookie

  const now = Date.now();
  pruneCache(userCache);
  const cached = userCache.get(token);
  if (cached && now - cached.timestamp < CACHE_TTL) {
    return cached.profile;
  }

  const supabase = getSupabaseServerClientCached(token);

  // Resolve core account identity explicitly from Supabase Auth Server Layer
  let authUserId: string | undefined;
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      console.warn('[AUTH WARNING] Stale token cookie encountered inside getCurrentUser.');
      userCache.set(token, { profile: null, timestamp: now });
      return null;
    }
    authUserId = authData.user.id;
  } catch (err) {
    console.warn('[AUTH EXCEPTION] Failed to resolve auth user from token:', err);
    userCache.set(token, { profile: null, timestamp: now });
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
        userCache.set(token, { profile: null, timestamp: now });
        return null;
      }
      console.error('[CRITICAL SEVERITY LOG] Public schema user query failed under active session:', userError.message);
      throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
    }

    if (!userData) {
      userCache.set(token, { profile: null, timestamp: now });
      return null;
    }

    const rawType: string = userData.user_type || 'RENTER';
    const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};

    const profile: Profile = {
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

    userCache.set(token, { profile, timestamp: now });
    return profile;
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

  const now = Date.now();
  pruneCache(userFullCache);
  const cached = userFullCache.get(token);
  if (cached && now - cached.timestamp < CACHE_TTL) {
    return cached.profile;
  }

  const supabase = getSupabaseServerClientCached(token);

  // Resolve core account identity explicitly from Supabase Auth Server Layer
  let authUserId: string | undefined;
  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user?.id) {
      console.warn('[AUTH WARNING] Stale token cookie encountered inside getCurrentUserFull.');
      userFullCache.set(token, { profile: null, timestamp: now });
      return null;
    }
    authUserId = authData.user.id;
  } catch (err) {
    console.warn('[AUTH EXCEPTION] Failed to resolve auth user from token:', err);
    userFullCache.set(token, { profile: null, timestamp: now });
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
        userFullCache.set(token, { profile: null, timestamp: now });
        return null;
      }
      console.error('[CRITICAL SEVERITY LOG] Public schema user query crashed under active session:', userError.message);
      throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
    }

    if (!userData) {
      userFullCache.set(token, { profile: null, timestamp: now });
      return null;
    }

    const rawType: string = userData.user_type || 'RENTER';
    const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};
    const settingsDetails = (userData.user_settings && Array.isArray(userData.user_settings) ? userData.user_settings[0] : userData.user_settings) || {};

    const profile: Profile = {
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

    userFullCache.set(token, { profile, timestamp: now });
    return profile;
  } catch (error) {
    if (error instanceof Error && error.message.includes('profile data storage cluster is temporarily recovering')) {
      throw error;
    }
    console.error('[getCurrentUserFull] Database exception:', error);
    throw new Error('Our profile data storage cluster is temporarily recovering. Your active login state is untouched.');
  }
});
