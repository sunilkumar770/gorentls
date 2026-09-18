// src/lib/auth.ts
import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { Profile, UserRole } from '@/types';
import { getSupabaseServerClientCached } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';

interface CachedProfile {
  profile: Profile | null;
  timestamp: number;
}

const userCache = new Map<string, CachedProfile>();
const CACHE_TTL = 0; // Disable in-memory cache in serverless — each request hits Supabase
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
 * Decodes and cryptographically verifies the session token using SUPABASE_JWT_SECRET.
 * Used by layouts and navbar checks to avoid heavy database join overhead.
 */
export const getLightweightUser = cache(async (): Promise<Profile | null> => {
  try {
    // 1. Attempt to read pre-resolved header injected by proxy
    const headersList = await headers();
    const headerUserId = headersList.get('x-user-id');
    const headerUserRole = headersList.get('x-user-role') as UserRole | null;

    if (headerUserId) {
      let resolvedFullName = 'GoRentls User';
      let resolvedRole: UserRole = headerUserRole || 'RENTER';
      let kycStatus: 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED' = 'PENDING';
      try {
        const supabase = getSupabaseServerClientCached('');
        const [userRes, profileRes] = await Promise.all([
          supabase.from('users').select('full_name, user_type').eq('id', headerUserId).single(),
          supabase.from('user_profiles').select('kyc_status').eq('user_id', headerUserId).single()
        ]);
        if (userRes?.data?.full_name) {
          resolvedFullName = userRes.data.full_name;
        }
        if (userRes?.data?.user_type) {
          resolvedRole = userRes.data.user_type.replace(/^ROLE_/, '').toUpperCase() as UserRole;
        }
        if (profileRes?.data?.kyc_status) {
          kycStatus = profileRes.data.kyc_status as any;
        }

        // Fallback to service role if user-scoped / anon client was restricted by RLS
        if ((!userRes?.data || !profileRes?.data) && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
          const { createClient } = await import('@supabase/supabase-js');
          const adminClient = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY
          );
          const [adminUser, adminProfile] = await Promise.all([
            adminClient.from('users').select('full_name, user_type').eq('id', headerUserId).maybeSingle(),
            adminClient.from('user_profiles').select('kyc_status').eq('user_id', headerUserId).maybeSingle()
          ]);
          if (adminUser?.data?.full_name) {
            resolvedFullName = adminUser.data.full_name;
          }
          if (adminUser?.data?.user_type) {
            resolvedRole = adminUser.data.user_type.replace(/^ROLE_/, '').toUpperCase() as UserRole;
          }
          if (adminProfile?.data?.kyc_status) {
            kycStatus = adminProfile.data.kyc_status as any;
          }
        }
      } catch (e) {
        // ignore
      }

      const isVerified = kycStatus === 'APPROVED';

      const profile: Profile = {
        id:              headerUserId,
        fullName:        resolvedFullName,
        email:           '',
        phone:           '',
        role:            resolvedRole,
        userType:        resolvedRole,
        kycStatus,
        isActive:        true,
        isVerified,
        profilePicture:  '',
        avatarUrl:       '',
        address:         '',
        city:            '',
        state:           '',
        pincode:         '',
        createdAt:       new Date().toISOString(),
        updatedAt:       new Date().toISOString(),
        subscriptionStatus: 'NONE',
        autoApproveBookings: false,
      };
      return profile;
    }

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
    if (!token) return null;

    const payload = await verifyAndParseToken(token);
    if (!payload || isTokenExpired(payload)) return null;

    let userType = (payload.role || 'RENTER') as UserRole;
    let dbFullName = '';
    let kycStatus: 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED' = 'PENDING';

    try {
      const supabase = getSupabaseServerClientCached(token);
      const [userRes, profileRes] = await Promise.all([
        supabase.from('users').select('full_name, user_type').eq('id', payload.sub).maybeSingle(),
        supabase.from('user_profiles').select('kyc_status').eq('user_id', payload.sub).maybeSingle()
      ]);
      const dbUser = userRes?.data;
      if (dbUser?.full_name) {
        dbFullName = dbUser.full_name;
      }
      if (dbUser?.user_type) {
        userType = dbUser.user_type.replace(/^ROLE_/, '').toUpperCase() as UserRole;
      } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
        // Fallback to service role if RLS blocked user token query
        const { createClient } = await import('@supabase/supabase-js');
        const adminClient = createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL,
          process.env.SUPABASE_SERVICE_ROLE_KEY
        );
        const { data: adminUser } = await adminClient
          .from('users')
          .select('full_name, user_type')
          .eq('id', payload.sub)
          .maybeSingle();
        if (adminUser?.full_name) dbFullName = adminUser.full_name;
        if (adminUser?.user_type) userType = adminUser.user_type.replace(/^ROLE_/, '').toUpperCase() as UserRole;
      }

      if (profileRes?.data?.kyc_status) {
        kycStatus = profileRes.data.kyc_status as any;
      }

      // If userType resolved to RENTER, check if user has published listings
      if (userType === 'RENTER' && payload.sub) {
        const { count } = await supabase
          .from('listings')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', payload.sub)
          .eq('is_published', true);
        if ((count ?? 0) > 0) {
          userType = 'OWNER' as UserRole;
        }
      }
    } catch (e) {
      // ignore
    }

    const isVerified = kycStatus === 'APPROVED';

    const profile: Profile = {
      id:              payload.sub,
      fullName:        dbFullName || payload.fullName || 'GoRentls User',
      email:           payload.email || '',
      phone:           '',
      role:            userType,
      userType:        userType,
      kycStatus,
      isActive:        true,
      isVerified,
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
  } catch (err) {
    console.error('[getLightweightUser] local self-verification failed:', err);
    return null;
  }
});

/**
 * HIGH-PERFORMANCE: Reads profile from RSC-cache or local verification.
 * Dedupes token checks within the React Request boundary.
 */
export const getCurrentUser = cache(async (): Promise<Profile | null> => {
  try {
    // 1. Attempt to read pre-resolved header injected by proxy
    const headersList = await headers();
    const headerUserId = headersList.get('x-user-id');
    const headerUserRole = headersList.get('x-user-role') as UserRole | null;

    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
    if (!token) return null;

    const now = Date.now();
    pruneCache(userCache);
    const cached = userCache.get(token);
    if (cached && (now - cached.timestamp < CACHE_TTL)) {
      return cached.profile;
    }

    const payload = await verifyAndParseToken(token);
    if (!payload || isTokenExpired(payload)) {
      userCache.set(token, { profile: null, timestamp: now });
      return null;
    }

    const supabase = getSupabaseServerClientCached(token);

    let userData: any = null;
    let userError: any = null;

    const res = await supabase
      .from('users')
      .select('*, user_profiles(*)')
      .eq('id', payload.sub)
      .maybeSingle();
    userData = res.data;
    userError = res.error;

    if (userError || !userData) {
      if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
        try {
          const { createClient } = await import('@supabase/supabase-js');
          const adminClient = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY
          );
          const adminRes = await adminClient
            .from('users')
            .select('*, user_profiles(*)')
            .eq('id', payload.sub)
            .maybeSingle();
          if (adminRes.data) {
            userData = adminRes.data;
            userError = null;
          }
        } catch {
          // ignore
        }
      }
    }

    if (userError || !userData) {
      console.warn('[getCurrentUser] Database query failed or blocked, utilizing safe fallback profile:', userError?.message || userError);
      const fallbackProfile: Profile = {
        id:              payload.sub,
        fullName:        payload.fullName || 'GoRentls User',
        email:           payload.email || '',
        phone:           '',
        role:            (payload.role || 'RENTER') as UserRole,
        userType:        (payload.role || 'RENTER') as UserRole,
        kycStatus:       'PENDING',
        isActive:        true,
        isVerified:      false,
        profilePicture:  '',
        avatarUrl:       '',
        address:         '',
        city:            '',
        state:           '',
        pincode:         '',
        createdAt:       new Date().toISOString(),
        updatedAt:       new Date().toISOString(),
        subscriptionStatus: 'NONE',
        autoApproveBookings: false,
      };
      userCache.set(token, { profile: fallbackProfile, timestamp: now });
      return fallbackProfile;
    }

    const rawType: string = userData.user_type || 'RENTER';
    let userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
    if (userType === 'RENTER' && payload.sub) {
      try {
        const { count } = await supabase
          .from('listings')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', payload.sub)
          .eq('is_published', true);
        if ((count ?? 0) > 0) {
          userType = 'OWNER' as UserRole;
        }
      } catch {
        // ignore
      }
    }
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};

    const profile: Profile = {
      id:              String(userData.id),
      fullName:        userData.full_name || 'GoRentls User',
      email:           userData.email || '',
      phone:           userData.phone || '',
      role:            userType,
      userType:        userType,
      kycStatus:       profileDetails.kyc_status || 'PENDING',
      isActive:        userData.is_active !== false,
      isVerified:      profileDetails.kyc_status === 'APPROVED',
      profilePicture:  profileDetails.profile_picture || '',
      avatarUrl:       profileDetails.profile_picture || '',
      address:         profileDetails.address || '',
      city:            profileDetails.city || '',
      state:           profileDetails.state || '',
      pincode:         profileDetails.pincode || '',
      createdAt:       userData.created_at || new Date().toISOString(),
      updatedAt:       userData.updated_at || new Date().toISOString(),
      subscriptionStatus: 'NONE',
      autoApproveBookings: false,
    };

    userCache.set(token, { profile, timestamp: now });
    return profile;
  } catch (error) {
    if (error instanceof Error && (
      error.message.includes('Dynamic server usage') ||
      (error as any).digest === 'DYNAMIC_SERVER_USAGE' ||
      (error as any).digest?.startsWith('NEXT_REDIRECT')
    )) {
      throw error;
    }
    console.error('[getCurrentUser] Resilient catch, returning null:', error);
    return null;
  }
});

/**
 * RSC data fetcher to load a fully consolidated user profile with settings and details.
 * Performs request-scoped caching using React's cache() to prevent redundant DB joins.
 */
export const getCurrentUserFull = cache(async (): Promise<Profile | null> => {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;
    if (!token) return null;

    // Verify token cryptographically before hitting the database
    const payload = await verifyAndParseToken(token);
    if (!payload || isTokenExpired(payload)) {
      return null;
    }

    let userData: any = null;
    let userErr: any = null;

    try {
      const supabase = getSupabaseServerClientCached(token);
      const res = await supabase
        .from('users')
        .select(`
          id,
          email,
          phone,
          full_name,
          user_type,
          is_active,
          created_at,
          updated_at,
          user_profiles (
            address,
            city,
            state,
            pincode,
            kyc_status,
            profile_picture
          )
        `)
        .eq('id', payload.sub)
        .maybeSingle();
      userData = res.data;
      userErr = res.error;

      // If user-token client failed or blocked by RLS, attempt fallback with service role key if available
      if (!userData && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
        const { createClient } = await import('@supabase/supabase-js');
        const adminClient = createClient(
          process.env.NEXT_PUBLIC_SUPABASE_URL,
          process.env.SUPABASE_SERVICE_ROLE_KEY
        );
        const adminRes = await adminClient
          .from('users')
          .select(`
            id,
            email,
            phone,
            full_name,
            user_type,
            is_active,
            created_at,
            updated_at,
            user_profiles (
              address,
              city,
              state,
              pincode,
              kyc_status,
              profile_picture
            )
          `)
          .eq('id', payload.sub)
          .maybeSingle();
        if (adminRes.data) {
          userData = adminRes.data;
          userErr = null;
        }
      }
    } catch (e: any) {
      userErr = e;
    }

    if (userErr || !userData) {
      console.warn('[getCurrentUserFull] database query failed or blocked, utilizing safe fallback profile:', userErr?.message || userErr);
      const fallbackProfile: Profile = {
        id:              payload.sub,
        fullName:        payload.fullName || 'GoRentls User',
        email:           payload.email || '',
        phone:           '',
        role:            (payload.role || 'RENTER') as UserRole,
        userType:        (payload.role || 'RENTER') as UserRole,
        kycStatus:       'PENDING',
        isActive:        true,
        isVerified:      false,
        profilePicture:  '',
        avatarUrl:       '',
        address:         '',
        city:            '',
        state:           '',
        pincode:         '',
        createdAt:       new Date().toISOString(),
        updatedAt:       new Date().toISOString(),
        subscriptionStatus: 'NONE',
        autoApproveBookings: false,
      };
      return fallbackProfile;
    }

    const userType = (userData.user_type || payload.role || 'RENTER') as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};

    let autoApproveBookings = false;
    try {
      const supabase = getSupabaseServerClientCached(token);
      const { data: initialSettings, error: settingsError } = await supabase
        .from('user_settings')
        .select('auto_approve_bookings')
        .eq('user_id', payload.sub)
        .maybeSingle();
      let settingsData = initialSettings;

      if ((settingsError || !settingsData) && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
        try {
          const { createClient } = await import('@supabase/supabase-js');
          const adminClient = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL,
            process.env.SUPABASE_SERVICE_ROLE_KEY
          );
          const adminSettings = await adminClient
            .from('user_settings')
            .select('auto_approve_bookings')
            .eq('user_id', payload.sub)
            .maybeSingle();
          if (adminSettings.data) {
            settingsData = adminSettings.data;
          }
        } catch {
          // ignore
        }
      }

      if (settingsData?.auto_approve_bookings !== undefined) {
        autoApproveBookings = settingsData.auto_approve_bookings;
      }
    } catch {
      // non-blocking fallback
    }

    let listingCount = 0;
    try {
      const supabase = getSupabaseServerClientCached(token);
      const { count } = await supabase
        .from('listings')
        .select('id', { count: 'exact', head: true })
        .eq('owner_id', payload.sub)
        .eq('is_published', true);
      listingCount = count ?? 0;
    } catch {
      // non-blocking fallback
    }

    let resolvedUserType = userType;
    if (resolvedUserType === 'RENTER' && listingCount > 0) {
      resolvedUserType = 'OWNER' as UserRole;
    }

    const profile: Profile = {
      id:              String(userData.id),
      fullName:        userData.full_name || 'GoRentls User',
      email:           userData.email || '',
      phone:           userData.phone || '',
      role:            resolvedUserType,
      userType:        resolvedUserType,
      kycStatus:       profileDetails.kyc_status || 'PENDING',
      isActive:        userData.is_active !== false,
      isVerified:      profileDetails.kyc_status === 'APPROVED',
      profilePicture:  profileDetails.profile_picture || '',
      avatarUrl:       profileDetails.profile_picture || '',
      address:         profileDetails.address || '',
      city:            profileDetails.city || '',
      state:           profileDetails.state || '',
      pincode:         profileDetails.pincode || '',
      createdAt:       userData.created_at || new Date().toISOString(),
      updatedAt:       userData.updated_at || new Date().toISOString(),
      subscriptionStatus: 'NONE',
      planType:           undefined,
      subscriptionExpiry: undefined,
      autoApproveBookings,
      listingCount,
    };

    return profile;
  } catch (error) {
    if (error instanceof Error && (
      error.message.includes('Dynamic server usage') ||
      (error as any).digest === 'DYNAMIC_SERVER_USAGE' ||
      (error as any).digest?.startsWith('NEXT_REDIRECT')
    )) {
      throw error;
    }
    console.error('[getCurrentUserFull] Resilient catch, falling back gracefully:', error);
    return null;
  }
});

export function clearAuthCache() {
  userCache.clear();
}
