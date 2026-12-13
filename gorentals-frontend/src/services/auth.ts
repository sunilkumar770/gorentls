import { supabase } from '@/lib/supabase';
const isSupabaseConfigured = true; // always Supabase
import type { Profile, UserRole } from '@/types';
import { safeStorage } from '@/lib/safeStorage';
import { setTokenAction, deleteTokenAction } from '@/app/actions/auth';
import { getToken } from '@/lib/cookies';
import { parseToken } from '@/utils/jwt';

// Shape the backend/Supabase actually returns
export interface BackendAuthResponse {
  accessToken: string;
  refreshToken?: string;
  userType: string;   // 'RENTER' | 'OWNER' | 'ADMIN'
  email: string;
  fullName: string;
  userId: string;
  [key: string]: unknown;
}

/** 
 * Normalizes the backend/Supabase auth response into a consistent frontend Profile shape.
 */
export function buildProfile(data: any, profileDetails?: any): Profile {
  if (!data) return {} as Profile;

  const rawType: string = (data.user_type as string) ?? (data.userType as string) ?? (data.role as string) ?? '';
  const userType = rawType.replace(/^ROLE_/, '').toUpperCase() as UserRole;

  const resolvedProfileDetails = profileDetails || (data.user_profiles && Array.isArray(data.user_profiles) ? data.user_profiles[0] : data.user_profiles) || {};
  
  // Resolve source-of-truth kyc_status using strict fallback evaluation rules
  const kycStatus = (resolvedProfileDetails?.kyc_status as string) ?? (data.kycStatus as string) ?? (data.kyc_status as string) ?? 'PENDING';

  return {
    id:              String(data.id ?? data.userId ?? ''),
    fullName:        (data.fullName as string) ?? (data.full_name as string) ?? (data.name as string) ?? 'GoRentls User',
    email:           (data.email as string)    ?? '',
    phone:           (data.phone as string)    ?? (data.phoneNumber as string) ?? '',
    role:            userType,
    userType:        userType,
    kycStatus:       kycStatus,
    isActive:        data.is_active !== false && data.isActive !== false,
    // CRITICAL CORE FIX: Absolute mirrored rule from server layout validation query
    isVerified:      kycStatus === 'APPROVED', 
    profilePicture:  (resolvedProfileDetails?.profile_picture as string) ?? (data.profilePicture as string) ?? (data.profile_picture as string) ?? '',
    address:         (resolvedProfileDetails?.address as string) ?? (data.address as string) ?? '',
    city:            (resolvedProfileDetails?.city as string) ?? (data.city as string) ?? '',
    state:           (resolvedProfileDetails?.state as string) ?? (data.state as string) ?? '',
    pincode:         (resolvedProfileDetails?.pincode as string) ?? (data.pincode as string) ?? '',
    postal_code:     (resolvedProfileDetails?.postal_code as string) ?? (resolvedProfileDetails?.pincode as string) ?? (data.pincode as string) ?? '',
    formatted_address: (resolvedProfileDetails?.formatted_address as string) ?? (data.formatted_address as string) ?? '',
    place_id:        (resolvedProfileDetails?.place_id as string) ?? (data.place_id as string) ?? '',
    latitude:        resolvedProfileDetails?.latitude !== undefined && resolvedProfileDetails?.latitude !== null ? Number(resolvedProfileDetails.latitude) : null,
    longitude:       resolvedProfileDetails?.longitude !== undefined && resolvedProfileDetails?.longitude !== null ? Number(resolvedProfileDetails.longitude) : null,
    locality:        (resolvedProfileDetails?.locality as string) ?? '',
    unit_number:     (resolvedProfileDetails?.unit_number as string) ?? '',
    building_name:   (resolvedProfileDetails?.building_name as string) ?? '',
    landmark:        (resolvedProfileDetails?.landmark as string) ?? '',
    address_source:  (resolvedProfileDetails?.address_source as string) ?? 'manual',
    trust_level:     (resolvedProfileDetails?.trust_level as string) ?? 'UNVERIFIED',
    accuracy_meters: resolvedProfileDetails?.accuracy_meters !== undefined && resolvedProfileDetails?.accuracy_meters !== null ? Number(resolvedProfileDetails.accuracy_meters) : null,
    is_address_verified: resolvedProfileDetails?.is_address_verified === true,
    address_verified_at: (resolvedProfileDetails?.address_verified_at as string) ?? null,
    createdAt:       (data.created_at as string) ?? (data.createdAt as string) ?? new Date().toISOString(),
    updatedAt:       (data.updated_at as string) ?? (data.updatedAt as string) ?? new Date().toISOString(),
  } as Profile;
}

/**
 * Write the JWT using unified cookie helper.
 */
export async function setToken(token: string): Promise<void> {
  await setTokenAction(token);
}

/**
 * Remove the JWT from all cookie locations.
 */
export async function clearToken(): Promise<void> {
  await deleteTokenAction();
  safeStorage.removeItem('gorentals_user');

  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  document.cookie = `token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 UTC; SameSite=Lax${secure}`;

  if (typeof window !== 'undefined') {
    try {
      const storageTypes = [window.localStorage, window.sessionStorage];
      storageTypes.forEach((storage) => {
        if (!storage) return;
        const keysToRemove: string[] = [];
        for (let i = 0; i < storage.length; i++) {
          const key = storage.key(i);
          if (key && (key.startsWith('sb-') || key.includes('supabase') || key.includes('auth-token'))) {
            keysToRemove.push(key);
          }
        }
        keysToRemove.forEach((key) => storage.removeItem(key));
      });
    } catch (e) {
      console.warn('[clearToken] Failed to clear Supabase keys from storage:', e);
    }
  }
}


export async function signIn(
  email: string,
  password: string
): Promise<{ data?: BackendAuthResponse; error?: string }> {
  // ── Supabase flow ──
  try {
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (authError) throw authError;
    if (!authData.user) throw new Error('No user found');

    // Fetch user details from public.users table (explicit columns to avoid leaking password_hash)
    const { data: userData, error: userError } = await supabase
      .from('users')
      .select('id, email, full_name, phone, user_type, is_active, created_at, updated_at')
      .eq('id', authData.user.id)
      .single();
    if (userError) throw userError;

    const token = authData.session?.access_token || '';
    if (token) await setToken(token);

    const response: BackendAuthResponse = {
      accessToken: token,
      refreshToken: authData.session?.refresh_token || undefined,
      userType: userData.user_type || 'RENTER',
      email: userData.email,
      fullName: userData.full_name || '',
      userId: userData.id,
    };
    return { data: response };
  } catch (error: unknown) {
    const err = error as { message?: string };
    const msg = err.message || 'Login failed. Please try again.';
    console.error('[signIn] Supabase', msg);
    return { error: msg };
  }
}

/** Legacy alias for signIn */
export const loginUser = signIn;

/**
 * Admin login specifically verifying role is ADMIN or SUPER_ADMIN.
 */
export async function adminSignIn(
  email: string,
  password: string,
  turnstileToken?: string
): Promise<{ data?: BackendAuthResponse; error?: string }> {
  try {
    const { adminSignInAction } = await import('@/app/actions/auth');
    const result = await adminSignInAction(email, password, turnstileToken);

    if (result.error || !result.data) {
      return { error: result.error || 'Admin login failed.' };
    }

    const token = result.data.accessToken;
    const refreshToken = result.data.refreshToken;

    if (token && refreshToken) {
      supabase.auth.setSession({
        access_token: token,
        refresh_token: refreshToken,
      }).catch((setErr) => {
        console.warn('[adminSignIn] Client setSession warning:', setErr);
      });
    }

    const response: BackendAuthResponse = {
      accessToken: result.data.accessToken,
      refreshToken: result.data.refreshToken,
      userType: result.data.userType,
      email: result.data.email,
      fullName: result.data.fullName,
      userId: result.data.userId,
    };
    return { data: response };
  } catch (error: unknown) {
    const err = error as { message?: string };
    const msg = err.message || 'Admin login failed.';
    console.error('[adminSignIn]', msg);
    return { error: msg };
  }
}

/** Legacy alias for adminSignIn */
export const loginAdmin = adminSignIn;

export const authService = {
  login: async (data: Record<string, unknown>): Promise<BackendAuthResponse> => {
    const res = await signIn(data.email as string, data.password as string);
    if (res.error) throw new Error(res.error);
    return res.data!;
  },

  register: async (data: Record<string, unknown>): Promise<BackendAuthResponse> => {
    const res = await signUp(
      data.email as string,
      data.password as string,
      data.fullName as string,
      data.phone as string,
      (data.userType || 'RENTER') as 'RENTER' | 'OWNER'
    );
    if (res.error) throw new Error(res.error);
    return res.data!;
  },

  getProfile: async (): Promise<Profile> => {
    // ── Supabase get profile with fallback to session, token, and cache ──
    let userId: string | null = null;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id) userId = user.id;
    } catch {}

    if (!userId) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user?.id) userId = session.user.id;
      } catch {}
    }

    if (!userId) {
      const token = getToken();
      if (token) {
        const claims = parseToken(token);
        if (claims?.sub) userId = claims.sub;
      }
    }

    if (!userId) {
      try {
        const cachedUser = safeStorage.getItem('gorentals_user');
        if (cachedUser) {
          const parsed = JSON.parse(cachedUser);
          if (parsed?.id) userId = parsed.id;
        }
      } catch {}
    }

    if (!userId) throw new Error('Not authenticated');

    const { data, error } = await supabase
      .from('users')
      .select('id, email, full_name, phone, user_type, is_active, created_at, updated_at, user_profiles(*)')
      .eq('id', userId)
      .single();
    if (error) throw error;

    return buildProfile(data);
  },

  updateProfile: async (data: Record<string, unknown>): Promise<Profile> => {
    // ── Supabase update profile with fallback to session, token, and cache ──
    let userId: string | null = null;
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user?.id) userId = user.id;
    } catch {}

    if (!userId) {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user?.id) userId = session.user.id;
      } catch {}
    }

    if (!userId) {
      const token = getToken();
      if (token) {
        const claims = parseToken(token);
        if (claims?.sub) userId = claims.sub;
      }
    }

    if (!userId) {
      try {
        const cachedUser = safeStorage.getItem('gorentals_user');
        if (cachedUser) {
          const parsed = JSON.parse(cachedUser);
          if (parsed?.id) userId = parsed.id;
        }
      } catch {}
    }

    if (!userId) throw new Error('Not authenticated');

    const userFields: Record<string, unknown> = {};
    const profileFields: Record<string, unknown> = {};

    if ('fullName' in data || 'full_name' in data) {
      userFields.full_name = data.fullName || data.full_name;
    }
    if ('phone' in data) {
      userFields.phone = data.phone;
    }

    if ('profilePicture' in data || 'profile_picture' in data) {
      profileFields.profile_picture = data.profilePicture || data.profile_picture;
    }
    if ('address' in data) profileFields.address = data.address;
    if ('city' in data) profileFields.city = data.city;
    if ('state' in data) profileFields.state = data.state;
    if ('pincode' in data) profileFields.pincode = data.pincode;
    if ('postal_code' in data) profileFields.postal_code = data.postal_code;
    if ('formatted_address' in data) profileFields.formatted_address = data.formatted_address;
    if ('place_id' in data) profileFields.place_id = data.place_id;
    if ('latitude' in data) profileFields.latitude = data.latitude;
    if ('longitude' in data) profileFields.longitude = data.longitude;
    if ('locality' in data) profileFields.locality = data.locality;
    if ('unit_number' in data) profileFields.unit_number = data.unit_number;
    if ('building_name' in data) profileFields.building_name = data.building_name;
    if ('landmark' in data) profileFields.landmark = data.landmark;
    if ('address_source' in data) profileFields.address_source = data.address_source;
    if ('trust_level' in data) profileFields.trust_level = data.trust_level;
    if ('accuracy_meters' in data) profileFields.accuracy_meters = data.accuracy_meters;
    if ('is_address_verified' in data) {
      profileFields.is_address_verified = data.is_address_verified;
      if (data.is_address_verified) {
        profileFields.address_verified_at = new Date().toISOString();
      }
    }

    if (Object.keys(userFields).length > 0) {
      const { error: uErr } = await supabase
        .from('users')
        .update(userFields)
        .eq('id', userId);
      if (uErr) throw uErr;
    }

    if (Object.keys(profileFields).length > 0) {
      const { error: pErr } = await supabase
        .from('user_profiles')
        .update(profileFields)
        .eq('user_id', userId);
      if (pErr) throw pErr;
    }

    return authService.getProfile();
  },

  logout: async () => {
    clearToken();
    if (isSupabaseConfigured) {
      try {
        await Promise.race([
          supabase.auth.signOut(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('SignOut Timeout')), 1000))
        ]);
      } catch (err) {
        console.warn('[authService] Supabase signOut failed or timed out:', err);
      }
    }
  }
};

/**
 * Initiates Google OAuth sign-in via Supabase.
 * Supabase will redirect the user to Google, then back to /auth/callback.
 */
export async function signInWithGoogle(role?: string): Promise<{ error?: string }> {
  try {
    let origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';

    if (origin.includes('gorentls.com')) {
      origin = 'https://www.gorentls.com';
    }

    const callbackUrl = new URL(`${origin}/auth/callback`);
    if (role) {
      callbackUrl.searchParams.set('role', role.toUpperCase());
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: callbackUrl.toString(),
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });

    if (error) return { error: error.message };
    return {};
  } catch {
    return { error: 'Failed to initiate Google sign-in' };
  }
}

export async function signUp(
  email: string,
  password: string,
  fullName: string,
  phone: string,
  userType: 'RENTER' | 'OWNER' = 'RENTER'
): Promise<{ data?: BackendAuthResponse; error?: string }> {
  // ── Supabase register ──
  try {
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          fullName,
          phone,
          user_type: userType,
        },
      },
    });
    if (authError) throw authError;
    if (!authData.user) throw new Error('Sign up failed');

    // ── Duplicate email detection ──
    // When email confirmation is enabled and the email already exists,
    // Supabase returns a user object with an EMPTY identities array and no session.
    // This is the only reliable way to detect a duplicate without exposing
    // whether an email is registered (for normal unconfirmed signups).
    const identities = authData.user.identities ?? [];
    if (identities.length === 0) {
      return {
        error: 'An account with this email already exists. Please sign in instead.',
      };
    }

    if (!authData.session) {
      // Genuine new account — email confirmation required
      return {
        error: 'Account created! Please check your email and click the verification link to activate your account before logging in.',
      };
    }

    // Session exists — user is authenticated immediately (email confirmation disabled)
    const token = authData.session.access_token;
    if (token) await setToken(token);

    const response: BackendAuthResponse = {
      accessToken: token,
      refreshToken: authData.session.refresh_token,
      userType: userType,
      email: email,
      fullName: fullName,
      userId: authData.user.id,
    };
    return { data: response };

  } catch (error: unknown) {
    const err = error as { message?: string };
    const msg = err.message || 'Failed to create account';
    console.error('[signUp] Supabase', msg);
    return { error: msg };
  }
}
