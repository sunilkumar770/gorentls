import { createClient } from '@supabase/supabase-js'

/**
 * Server-only Supabase client for public catalog reads.
 * Uses the anon key (safe for published listings) and bypasses
 * cookie/session overhead entirely on the server.
 */
export const catalogClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co',
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder'
)
