// src/lib/auth.ts
import { cache } from 'react';
import { cookies } from 'next/headers';
import { Profile, UserRole } from '@/types';
import { getSupabaseServerClientCached, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { AUTH_TOKEN_COOKIE, LEGACY_TOKEN_COOKIE } from '@/lib/auth-cookies';

interface ResolvedServerSession {
  userId: string;
  email?: string;
  token: string;
  verifiedPayload: any;
}

export const resolveServerAuthSession = cache(async (): Promise<ResolvedServerSession | null> => {
  const cookieStore = await cookies();
  const token =
    cookieStore.get(AUTH_TOKEN_COOKIE)?.value || cookieStore.get(LEGACY_TOKEN_COOKIE)?.value;

  if (token) {
    try {
      const verifiedPayload = await verifyAndParseToken(token);
      if (verifiedPayload && !isTokenExpired(verifiedPayload) && verifiedPayload.sub) {
        return {
          userId: verifiedPayload.sub,
          email: verifiedPayload.email,
          token,
          verifiedPayload,
        };
      }
    } catch {
      // Invalid or unverified token; fall back to Supabase SSR cookies
    }
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (supabaseUrl && supabaseAnonKey) {
    try {
      const { createServerClient } = await import('@supabase/ssr');
      const ssrClient = createServerClient(supabaseUrl, supabaseAnonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {},
        },
      });
      const [{ data: { user } }, { data: { session } }] = await Promise.all([
        ssrClient.auth.getUser(),
        ssrClient.auth.getSession(),
      ]);
      if (user?.id) {
        return {
          userId: user.id,
          email: user.email,
          token: session?.access_token || '',
          verifiedPayload: null,
        };
      }
    } catch {}
  }

  return null;
});


/**
 * HIGH-PERFORMANCE: Local token self-verification split.
 * Decodes and cryptographically verifies the session token using SUPABASE_JWT_SECRET.
 * Used by layouts and navbar checks to avoid heavy database join overhead.
 */
export const getLightweightUser = cache(async (): Promise<Profile | null> => {
  try {
    const resolvedSession = await resolveServerAuthSession();
    if (!resolvedSession) {
      return null;
    }

    const { userId, email, token, verifiedPayload } = resolvedSession;
    const authUser = { id: userId, email };

    let dbUser: {
      id?: string;
      email?: string | null;
      full_name?: string | null;
      user_type?: string | null;
      is_active?: boolean | null;
    } | null = null;
    let userLookupFailed = false;
    let kycStatus: 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED' = 'PENDING';

    try {
      const supabase = getSupabaseServerClientCached(token || '');
      const [userRes, profileRes] = await Promise.all([
        supabase.from('users').select('id, email, full_name, user_type, is_active').eq('id', authUser.id).maybeSingle(),
        supabase.from('user_profiles').select('kyc_status').eq('user_id', authUser.id).maybeSingle()
      ]);

      if (!userRes.error && userRes.data) {
        dbUser = userRes.data;
      } else {
        try {
          const adminClient = getSupabaseAdminClient();
          const adminRes = await adminClient
            .from('users')
            .select('id, email, full_name, user_type, is_active')
            .eq('id', authUser.id)
            .maybeSingle();
          if (!adminRes.error && adminRes.data) {
            dbUser = adminRes.data;
          } else if (adminRes.error) {
            userLookupFailed = true;
          }
        } catch {
          if (userRes.error) {
            userLookupFailed = true;
          }
        }
      }

      if (profileRes?.data?.kyc_status) {
        kycStatus = profileRes.data.kyc_status as any;
      } else if (!profileRes?.data) {
        try {
          const adminClient = getSupabaseAdminClient();
          const adminProfRes = await adminClient
            .from('user_profiles')
            .select('kyc_status')
            .eq('user_id', authUser.id)
            .maybeSingle();
          if (adminProfRes?.data?.kyc_status) {
            kycStatus = adminProfRes.data.kyc_status as any;
          }
        } catch {
          // Non-blocking profile fallback
        }
      }
    } catch {
      userLookupFailed = true;
    }

    if (userLookupFailed || !dbUser || dbUser.is_active === false || dbUser.is_active === null) {
      return null;
    }
    const isActive = true;

    const userType = String(dbUser.user_type || 'RENTER').replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const dbFullName = dbUser.full_name || '';
    const isVerified = kycStatus === 'APPROVED';

    let listingCount: number | undefined = undefined;
    if (userType === 'OWNER') {
      try {
        const adminClient = getSupabaseAdminClient();
        const { count } = await adminClient
          .from('listings')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', String(dbUser.id || authUser.id))
          .eq('is_published', true)
          .eq('status', 'active');
        listingCount = count ?? 0;
      } catch {
        listingCount = undefined;
      }
    }

    const profile: Profile = {
      id:              String(dbUser.id || authUser.id),
      fullName:        dbFullName || verifiedPayload?.fullName || 'GoRentls User',
      email:           dbUser.email || authUser.email || '',
      phone:           '',
      role:            userType,
      userType:        userType,
      kycStatus,
      isActive,
      isVerified,
      profilePicture:  '',
      avatarUrl:       '',
      address:         '',
      city:            '',
      state:           '',
      pincode:         '',
      createdAt:       verifiedPayload?.iat ? new Date(verifiedPayload.iat * 1000).toISOString() : new Date().toISOString(),
      updatedAt:       verifiedPayload?.iat ? new Date(verifiedPayload.iat * 1000).toISOString() : new Date().toISOString(),
      subscriptionStatus: 'NONE',
      planType:           undefined,
      subscriptionExpiry: undefined,
      autoApproveBookings: false,
      listingCount,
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
    const resolvedSession = await resolveServerAuthSession();
    if (!resolvedSession) return null;

    const { userId, token } = resolvedSession;
    const supabase = getSupabaseServerClientCached(token);

    let userData: any = null;
    let userError: any = null;

    const res = await supabase
      .from('users')
      .select('id, email, phone, full_name, user_type, is_active, created_at, updated_at, user_profiles(*)')
      .eq('id', userId)
      .maybeSingle();
    userData = res.data;
    userError = res.error;

    if (userError || !userData) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('users')
          .select('id, email, phone, full_name, user_type, is_active, created_at, updated_at, user_profiles(*)')
          .eq('id', userId)
          .maybeSingle();
        if (!adminRes.error && adminRes.data) {
          userData = adminRes.data;
          userError = null;
        } else if (adminRes.error) {
          userError = adminRes.error;
        }
      } catch {
        // ignore admin client fallback errors
      }
    }

    if (userError || !userData || userData.is_active === false || userData.is_active === null) {
      if (userError || !userData) {
        console.warn('[getCurrentUser] Database query failed or user row missing:', userError?.message || userError);
      }
      return null;
    }

    const rawType: string = userData.user_type || 'RENTER';
    const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;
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
    const resolvedSession = await resolveServerAuthSession();
    if (!resolvedSession) return null;

    const { userId, token } = resolvedSession;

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
        .eq('id', userId)
        .maybeSingle();
      userData = res.data;
      userErr = res.error;

      // If user-token client failed or blocked by RLS, attempt fallback with service role key if available
      if (!userData) {
        try {
          const adminClient = getSupabaseAdminClient();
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
            .eq('id', userId)
            .maybeSingle();
          if (!adminRes.error && adminRes.data) {
            userData = adminRes.data;
            userErr = null;
          } else if (adminRes.error) {
            userErr = adminRes.error;
          }
        } catch {
          // ignore admin client fallback errors
        }
      }
    } catch (e: any) {
      userErr = e;
    }

    if (userErr || !userData || userData.is_active === false || userData.is_active === null) {
      if (userErr || !userData) {
        console.warn('[getCurrentUserFull] Database query failed or user row missing:', userErr?.message || userErr);
      }
      return null;
    }

    const userType = String(userData.user_type || 'RENTER').replace(/^ROLE_/, '').toUpperCase() as UserRole;
    const profileDetails = (userData.user_profiles && Array.isArray(userData.user_profiles) ? userData.user_profiles[0] : userData.user_profiles) || {};

    let autoApproveBookings = false;
    try {
      const supabase = getSupabaseServerClientCached(token);
      const { data: initialSettings, error: settingsError } = await supabase
        .from('user_settings')
        .select('auto_approve_bookings')
        .eq('user_id', userId)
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
            .eq('user_id', userId)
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
    let publishedListingCount = 0;
    try {
      const supabase = getSupabaseServerClientCached(token);
      const [totalRes, publishedRes] = await Promise.all([
        supabase
          .from('listings')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', userId)
          .neq('status', 'deleted'),
        supabase
          .from('listings')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', userId)
          .eq('is_published', true)
          .eq('status', 'active'),
      ]);

      let totalCount = totalRes.error ? null : totalRes.count;
      let pubCount = publishedRes.error ? null : publishedRes.count;

      if (totalCount === null || pubCount === null) {
        try {
          const adminClient = getSupabaseAdminClient();
          const [adminTotal, adminPub] = await Promise.all([
            adminClient
              .from('listings')
              .select('id', { count: 'exact', head: true })
              .eq('owner_id', userId)
              .neq('status', 'deleted'),
            adminClient
              .from('listings')
              .select('id', { count: 'exact', head: true })
              .eq('owner_id', userId)
              .eq('is_published', true)
              .eq('status', 'active'),
          ]);
          if (!adminTotal.error && typeof adminTotal.count === 'number') {
            totalCount = adminTotal.count;
          }
          if (!adminPub.error && typeof adminPub.count === 'number') {
            pubCount = adminPub.count;
          }
        } catch {
          // ignore admin fallback errors
        }
      }

      listingCount = typeof totalCount === 'number' ? totalCount : 0;
      publishedListingCount = typeof pubCount === 'number' ? pubCount : 0;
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
      publishedListingCount,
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
  // In-memory userCache was pruned in favor of React request-scoped cache()
}
