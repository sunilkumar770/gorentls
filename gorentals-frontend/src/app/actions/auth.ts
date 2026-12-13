'use server';

import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import { verifyTurnstileToken } from '@/lib/turnstile';
import { parseToken, verifyAndParseToken, isTokenExpired } from '@/utils/jwt';
import { clearAuthCache } from '@/lib/auth';
import { revalidatePath } from 'next/cache';

function resolveCookieDomain(host: string | null): string | undefined {
  if (process.env.NODE_ENV !== 'production' || !host) {
    return undefined;
  }
  const hostname = host.split(':')[0].toLowerCase();
  if (hostname === 'gorentls.com' || hostname.endsWith('.gorentls.com')) {
    return 'gorentls.com';
  }
  return undefined;
}

function getAdminAuthClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error('Supabase environment variables missing');
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function syncGoogleUser(googleUser: { 
  id: string; 
  email: string; 
  full_name?: string;
  user_type?: 'RENTER' | 'OWNER';
}) {
  // 0. Verify caller session to prevent unauthenticated arbitrary role mutation
  const cookieStore = await cookies();
  const token = cookieStore.get('gorentals_token')?.value || cookieStore.get('token')?.value;

  let authenticatedCallerId: string | null = null;
  if (token) {
    try {
      const payload = await verifyAndParseToken(token);
      if (payload && !isTokenExpired(payload) && payload.sub) {
        authenticatedCallerId = payload.sub;
      }
    } catch {}
  }

  if (!authenticatedCallerId) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (supabaseUrl && supabaseAnonKey) {
      try {
        const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
          cookies: {
            getAll() {
              return cookieStore.getAll();
            },
            setAll() {},
          },
        });
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          authenticatedCallerId = user.id;
        }
      } catch {}
    }
  }

  if (!authenticatedCallerId || authenticatedCallerId !== googleUser.id) {
    throw new Error('Unauthorized: Valid authenticated caller session matching target user is required');
  }

  const adminAuthClient = getAdminAuthClient();
  const fullName = googleUser.full_name || googleUser.email.split('@')[0] || 'GoRentls User';
  const targetRole = googleUser.user_type || 'RENTER';

  // 1. Check if user already exists
  const { data: existingUser, error: fetchError } = await adminAuthClient
    .from('users')
    .select('id, user_type')
    .eq('id', googleUser.id)
    .maybeSingle();

  if (existingUser) {
    if (targetRole === 'OWNER' && existingUser.user_type === 'RENTER') {
      // Upgrade existing Renter to Owner
      const { error: updateError } = await adminAuthClient
        .from('users')
        .update({ user_type: 'OWNER' })
        .eq('id', googleUser.id);
      
      if (updateError) {
        console.error('[syncGoogleUser] Failed to upgrade user to OWNER:', updateError);
        throw new Error('Failed to upgrade user role');
      }

      // Sync auth metadata to prevent JWT claim staleness
      await adminAuthClient.auth.admin.updateUserById(googleUser.id, {
        user_metadata: { user_type: 'OWNER' },
        app_metadata: { user_type: 'OWNER', role: 'OWNER' }
      });

      // Write audit log
      const headersList = await headers();
      const clientIp = headersList.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
      await adminAuthClient.from('admin_audit_logs').insert({
        action: 'USER_ROLE_UPGRADE',
        entity_type: 'users',
        entity_id: googleUser.id,
        description: `User ${googleUser.email} self-upgraded role from RENTER to OWNER during Google OAuth flow.`,
        ip_address: clientIp,
        before_state: JSON.stringify({ user_type: 'RENTER' }),
        after_state: JSON.stringify({ user_type: 'OWNER' })
      });

      return { success: true, user_type: 'OWNER' };
    }
    return { success: true, user_type: existingUser.user_type };
  }

  // 2. Insert new user
  const { error: userError } = await adminAuthClient.from('users').insert({
    id: googleUser.id,
    email: googleUser.email,
    full_name: fullName,
    user_type: targetRole,
  });

  if (userError) {
    console.error('[syncGoogleUser] Failed to insert user:', userError);
    throw new Error('Failed to create user record');
  }

  // Upgrade new user's auth metadata if OWNER
  if (targetRole === 'OWNER') {
    await adminAuthClient.auth.admin.updateUserById(googleUser.id, {
      user_metadata: { user_type: 'OWNER' },
      app_metadata: { user_type: 'OWNER', role: 'OWNER' }
    });
  }

  // 3. Upsert user_profiles
  const { error: profileError } = await adminAuthClient.from('user_profiles').upsert({
    user_id: googleUser.id,
    kyc_status: 'PENDING',
  }, { onConflict: 'user_id', ignoreDuplicates: true });

  if (profileError) {
    console.error('[syncGoogleUser] Failed to upsert profile:', profileError);
    throw new Error('Failed to create user profile');
  }

  // 4. Upsert user_settings
  const { error: settingsError } = await adminAuthClient.from('user_settings').upsert({
    user_id: googleUser.id,
  }, { onConflict: 'user_id', ignoreDuplicates: true });

  if (settingsError) {
    console.error('[syncGoogleUser] Failed to upsert settings:', settingsError);
    throw new Error('Failed to create user settings');
  }

  return { success: true, user_type: targetRole };
}

export async function signInAction(email: string, password: string, turnstileToken: string) {
  const headersList = await headers();
  const clientIp = headersList.get('x-forwarded-for')?.split(',')[0].trim() || undefined;

  // 1. Turnstile captcha validation
  const verifyData = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!verifyData.success) {
    return { error: 'Bot verification failed. Please try again.' };
  }

  // 2. Initialize Supabase SSR client for setting cookies
  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {}
      },
    },
  });

  // 3. Perform server-side login
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (authError) {
    return { error: authError.message };
  }

  if (!authData.user) {
    return { error: 'No user found' };
  }

  // Fetch role details from public.users table (Server side query)
  const { data: userData, error: userError } = await supabase
    .from('users')
    .select('*')
    .eq('id', authData.user.id)
    .single();

  if (userError) {
    return { error: userError.message || 'Failed to fetch user profiles' };
  }

  let token = authData.session?.access_token || '';
  let refreshToken = authData.session?.refresh_token || undefined;
  const targetRole = userData.user_type || 'RENTER';

  // Synchronize app_metadata if stale or missing to ensure JWT contains correct role claims
  if (authData.user.app_metadata?.user_type !== targetRole) {
    try {
      const adminAuthClient = getAdminAuthClient();
      await adminAuthClient.auth.admin.updateUserById(authData.user.id, {
        app_metadata: { user_type: targetRole, role: targetRole },
      });
      const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession(
        refreshToken ? { refresh_token: refreshToken } : undefined
      );
      if (!refreshError && refreshData?.session?.access_token) {
        token = refreshData.session.access_token;
        refreshToken = refreshData.session.refresh_token || refreshToken;
      }
    } catch (syncErr) {
      console.warn('[signInAction] Metadata sync warning:', syncErr);
    }
  }

  // Synchronize token cookie for legacy middleware compatibility
  if (token) {
    const cookieDomain = resolveCookieDomain(headersList.get('x-forwarded-host') || headersList.get('host'));
    cookieStore.set('gorentals_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 1 day
      path: '/',
      domain: cookieDomain,
    });
  }

  clearAuthCache();

  const response = {
    accessToken: token,
    refreshToken,
    userType: targetRole,
    email: userData.email,
    fullName: userData.full_name || '',
    userId: userData.id,
  };

  return { success: true, data: response };
}

export async function adminSignInAction(email: string, password: string, turnstileToken?: string) {
  const headersList = await headers();
  const clientIp = headersList.get('x-forwarded-for')?.split(',')[0].trim() || undefined;

  // 1. Enforce mandatory Turnstile captcha validation
  if (!turnstileToken || !turnstileToken.trim()) {
    return { error: 'Bot verification token is required. Please complete the verification challenge.' };
  }

  const verifyData = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!verifyData.success) {
    return { error: 'Bot verification failed. Please try again.' };
  }

  // 2. Initialize Supabase SSR client for setting cookies
  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {}
      },
    },
  });

  // 3. Perform server-side login
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (authError) {
    return { error: authError.message };
  }

  if (!authData.user) {
    return { error: 'No user found' };
  }

  // 4. Verify administrative role from public.users table
  const adminAuthClient = getAdminAuthClient();
  const { data: userData, error: userError } = await adminAuthClient
    .from('users')
    .select('*')
    .eq('id', authData.user.id)
    .single();

  if (userError || !userData) {
    await supabase.auth.signOut();
    return { error: userError?.message || 'Failed to fetch administrative user profile.' };
  }

  const rawRole = (userData.user_type || '').replace(/^ROLE_/, '').toUpperCase();
  if (rawRole !== 'ADMIN' && rawRole !== 'SUPER_ADMIN') {
    await supabase.auth.signOut();
    return { error: 'Access denied. Administrative credentials required.' };
  }

  if (userData.is_active === false || userData.is_active === null) {
    await supabase.auth.signOut();
    return { error: 'Administrative account is deactivated. Contact a Super Admin.' };
  }

  // 5. Synchronize app_metadata in auth.users so JWT claims contain the verified admin role
  try {
    await adminAuthClient.auth.admin.updateUserById(authData.user.id, {
      app_metadata: { user_type: rawRole, role: rawRole }
    });
  } catch (syncErr) {
    console.warn('[adminSignInAction] Failed to update auth.users app_metadata:', syncErr);
  }

  // 6. Refresh session on server to issue a new JWT containing the verified admin claims
  let token = authData.session?.access_token || '';
  let refreshToken = authData.session?.refresh_token || undefined;

  try {
    const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession(
      refreshToken ? { refresh_token: refreshToken } : undefined
    );
    if (!refreshError && refreshData?.session?.access_token) {
      token = refreshData.session.access_token;
      refreshToken = refreshData.session.refresh_token || refreshToken;
    }
  } catch (refreshErr) {
    console.warn('[adminSignInAction] Session refresh warning:', refreshErr);
  }

  // 7. Write token cookie
  if (token) {
    const cookieDomain = resolveCookieDomain(headersList.get('x-forwarded-host') || headersList.get('host'));
    cookieStore.set('gorentals_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 1 day
      path: '/',
      domain: cookieDomain,
    });
  }

  clearAuthCache();

  const response = {
    accessToken: token,
    refreshToken,
    userType: rawRole,
    email: userData.email,
    fullName: userData.full_name || '',
    userId: userData.id,
  };

  return { success: true, data: response };
}

export async function signUpAction(
  email: string,
  password: string,
  fullName: string,
  phone: string,
  userType: 'RENTER' | 'OWNER',
  turnstileToken: string
) {
  const headersList = await headers();
  const clientIp = headersList.get('x-forwarded-for')?.split(',')[0].trim() || undefined;

  // 1. Turnstile validation
  const verifyData = await verifyTurnstileToken(turnstileToken, clientIp);
  if (!verifyData.success) {
    return { error: 'Bot verification failed. Please try again.' };
  }

  // 2. Initialize Supabase SSR client for setting cookies
  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {}
      },
    },
  });

  // 3. Perform server-side registration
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

  if (authError) {
    return { error: authError.message };
  }

  if (!authData.user) {
    return { error: 'Sign up failed' };
  }

  const identities = authData.user.identities ?? [];
  if (identities.length === 0) {
    return {
      error: 'An account with this email already exists. Please sign in instead.',
    };
  }

  // 4. Secure role synchronization: Write role to app_metadata via admin client
  try {
    const adminAuthClient = getAdminAuthClient();
    await adminAuthClient.auth.admin.updateUserById(authData.user.id, {
      app_metadata: { user_type: userType, role: userType },
    });

    // Ensure public.users table is synchronized
    await adminAuthClient.from('users').upsert({
      id: authData.user.id,
      email: email,
      full_name: fullName,
      user_type: userType,
      updated_at: new Date().toISOString(),
    });
  } catch (adminSyncErr) {
    console.warn('[signUpAction] Admin role sync warning:', adminSyncErr);
  }

  if (!authData.session) {
    return {
      error: 'Account created! Please check your email and click the verification link to activate your account before logging in.',
    };
  }

  // 5. Force session refresh to ensure the issued JWT contains app_metadata claims
  let token = authData.session.access_token;
  let refreshToken = authData.session.refresh_token;

  try {
    const { data: refreshedSessionData, error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshError && refreshedSessionData?.session?.access_token) {
      token = refreshedSessionData.session.access_token;
      refreshToken = refreshedSessionData.session.refresh_token;
    }
  } catch (refreshErr) {
    console.warn('[signUpAction] Session refresh warning:', refreshErr);
  }

  if (token) {
    const cookieDomain = resolveCookieDomain(headersList.get('x-forwarded-host') || headersList.get('host'));
    cookieStore.set('gorentals_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 1 day
      path: '/',
      domain: cookieDomain,
    });
  }

  const response = {
    accessToken: token,
    refreshToken: refreshToken,
    userType: userType,
    email: email,
    fullName: fullName,
    userId: authData.user.id,
  };

  return { success: true, data: response };
}

export async function setTokenAction(token: string) {
  const headersList = await headers();
  const cookieStore = await cookies();
  const cookieDomain = resolveCookieDomain(headersList.get('x-forwarded-host') || headersList.get('host'));
  cookieStore.set('gorentals_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24, // 1 day
    path: '/',
    domain: cookieDomain,
  });
}

export async function deleteTokenAction() {
  const headersList = await headers();
  const cookieStore = await cookies();
  const cookieDomain = resolveCookieDomain(headersList.get('x-forwarded-host') || headersList.get('host'));
  cookieStore.set('gorentals_token', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    expires: new Date(0),
    path: '/',
    domain: cookieDomain,
  });
}

export async function upgradeToOwnerAction() {
  const cookieStore = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {}
      },
    },
  });

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return { error: 'Authentication required' };
  }

  const userId = user.id;
  const userEmail = user.email || '';

  try {
    const adminAuthClient = getAdminAuthClient();
    const { data: userData, error: userError } = await adminAuthClient
      .from('users')
      .select('id, user_type')
      .eq('id', userId)
      .single();

    if (userError || !userData) {
      throw new Error(userError?.message || 'Failed to fetch user record');
    }

    if (userData.user_type === 'OWNER' || userData.user_type === 'ADMIN' || userData.user_type === 'SUPER_ADMIN') {
      return { success: true, message: 'Already an owner' };
    }

    // 1. Update public.users
    const { error: updateError } = await adminAuthClient
      .from('users')
      .update({ user_type: 'OWNER' })
      .eq('id', userId);

    if (updateError) {
      throw updateError;
    }

    // 2. Update auth.users metadata for custom JWT claims
    const { error: authUpdateError } = await adminAuthClient.auth.admin.updateUserById(userId, {
      user_metadata: { user_type: 'OWNER' },
      app_metadata: { user_type: 'OWNER', role: 'OWNER' }
    });

    if (authUpdateError) {
      throw authUpdateError;
    }

    const headersList = await headers();

    // 2.5 Refresh the user session on the server to generate a new JWT with updated claims
    const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError) {
      console.error('[upgradeToOwnerAction] Failed to refresh session on server:', refreshError);
    } else if (refreshData?.session) {
      const cookieDomain = resolveCookieDomain(headersList.get('x-forwarded-host') || headersList.get('host'));
      cookieStore.set('gorentals_token', refreshData.session.access_token, {
        path: '/',
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        domain: cookieDomain,
      });
    }

    // 3. Log audit trail entry in public.admin_audit_logs
    const clientIp = headersList.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';

    await adminAuthClient.from('admin_audit_logs').insert({
      action: 'USER_ROLE_UPGRADE',
      entity_type: 'users',
      entity_id: userId,
      description: `User ${userEmail} self-upgraded role from RENTER to OWNER via Renter Dashboard Upgrade flow.`,
      ip_address: clientIp,
      before_state: JSON.stringify({ user_type: 'RENTER' }),
      after_state: JSON.stringify({ user_type: 'OWNER' })
    });

    clearAuthCache();
    revalidatePath('/dashboard', 'layout');
    revalidatePath('/owner', 'layout');

    return { success: true };
  } catch (err: any) {
    console.error('[upgradeToOwnerAction] Failed to upgrade user:', err);
    return { error: err.message || 'Failed to upgrade account' };
  }
}
