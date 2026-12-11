import { createClient } from '@supabase/supabase-js';

/**
 * Administrative Supabase client using SUPABASE_SERVICE_ROLE_KEY.
 * Bypasses Row Level Security (RLS) for server-side administrative operations.
 * SUPABASE_SERVICE_ROLE_KEY must NEVER be prefixed with NEXT_PUBLIC_
 * and must only be executed in server environments (API routes, server actions).
 */
export function getSupabaseAdminClient() {
  if (typeof window !== 'undefined') {
    throw new Error('getSupabaseAdminClient() must never be executed in a browser environment.');
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error('Missing Supabase admin credentials in environment (NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY)');
  }

  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export default getSupabaseAdminClient;
