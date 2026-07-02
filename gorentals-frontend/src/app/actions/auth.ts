'use server';

import { createClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

// Initialize admin client with the service role key to bypass RLS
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
  const verifyRes = await fetch(`${process.env.NEXT_PUBLIC_APP_URL || 'https://www.gorentls.com'}/api/auth/verify-turnstile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: turnstileToken }),
  });
  const verifyData = await verifyRes.json();
  if (!verifyData.success) {
    return { error: 'Bot verification failed. Please try again.' };
  }
  return { success: true };
}

export async function signUpAction(email: string, password: string, turnstileToken: string) {
  const verifyRes = await fetch(`${process.env.NEXT_PUBLIC_APP_URL || 'https://www.gorentls.com'}/api/auth/verify-turnstile`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: turnstileToken }),
  });
  const verifyData = await verifyRes.json();
  if (!verifyData.success) {
    return { error: 'Bot verification failed. Please try again.' };
  }
  return { success: true };
}

export async function setTokenAction(token: string) {
  const cookieStore = await cookies();
  cookieStore.set('gorentals_token', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 60 * 60 * 24 * 7, // 7 days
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
