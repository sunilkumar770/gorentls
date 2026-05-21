import { createClient } from '@supabase/supabase-js'

/**
 * Server-only Supabase client for public catalog reads.
 * Uses the anon key (safe for published listings) and bypasses
 * cookie/session overhead entirely on the server.
 */
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder';

export const catalogClient = createClient(supabaseUrl, supabaseKey);
