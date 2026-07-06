'use server';

import { createServerClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import { verifyTurnstileToken } from '@/lib/turnstile';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

// Initialize admin client with the service role key to bypass RLS for background sync
const adminAuthClient = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
});

export async function syncGoogleUser(googleUser: { id: string, email: string, full_name?: string }) {
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error('Supabase environment variables missing');
  }

  const fullName = googleUser.full_name || googleUser.email.split('@')[0] || 'GoRentls User';

  // 1. Upsert public.users
  const { error: userError } = await adminAuthClient.from('users').upsert({
    id: googleUser.id,
    email: googleUser.email,
    full_name: fullName,
    user_type: 'RENTER',
  }, { onConflict: 'id', ignoreDuplicates: true });

  if (userError) {
    console.error('[syncGoogleUser] Failed to upsert user:', userError);
    throw new Error('Failed to create user record');
  }

  // 2. Upsert user_profiles
  const { error: profileError } = await adminAuthClient.from('user_profiles').upsert({
    user_id: googleUser.id,
    kyc_status: 'PENDING',
  }, { onConflict: 'user_id', ignoreDuplicates: true });

  if (profileError) {
    console.error('[syncGoogleUser] Failed to upsert profile:', profileError);
    throw new Error('Failed to create user profile');
  }

  // 3. Upsert user_settings
  const { error: settingsError } = await adminAuthClient.from('user_settings').upsert({
    user_id: googleUser.id,
  }, { onConflict: 'user_id', ignoreDuplicates: true });

  if (settingsError) {
    console.error('[syncGoogleUser] Failed to upsert settings:', settingsError);
    throw new Error('Failed to create user settings');
  }

  return { success: true, user_type: 'RENTER' };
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
  const supabase = createServerClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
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

  const token = authData.session?.access_token || '';

  // Synchronize token cookie for legacy middleware compatibility
  if (token) {
    cookieStore.set('gorentals_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 1 day
      path: '/',
      domain: process.env.NODE_ENV === 'production' ? 'gorentls.com' : undefined,
    });
  }

  const response = {
    accessToken: token,
    refreshToken: authData.session?.refresh_token || undefined,
    userType: userData.user_type || 'RENTER',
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
  const supabase = createServerClient(supabaseUrl, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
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

  if (!authData.session) {
    return {
      error: 'Account created! Please check your email and click the verification link to activate your account before logging in.',
    };
  }

  const token = authData.session.access_token;
  if (token) {
    cookieStore.set('gorentals_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24, // 1 day
      path: '/',
      domain: process.env.NODE_ENV === 'production' ? 'gorentls.com' : undefined,
    });
  }

  const response = {
    accessToken: token,
    refreshToken: authData.session.refresh_token,
    userType: userType,
    email: email,
    fullName: fullName,
    userId: authData.user.id,
  };

  return { success: true, data: response };
}

export async function setTokenAction(token: string) {
  const cookieStore = await cookies();
  cookieStore.set('gorentals_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 60 * 60 * 24, // 1 day
    path: '/',
    domain: process.env.NODE_ENV === 'production' ? 'gorentls.com' : undefined,
  });
}

export async function deleteTokenAction() {
  const cookieStore = await cookies();
  cookieStore.set('gorentals_token', '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    expires: new Date(0),
    path: '/',
    domain: process.env.NODE_ENV === 'production' ? 'gorentls.com' : undefined,
  });
}
