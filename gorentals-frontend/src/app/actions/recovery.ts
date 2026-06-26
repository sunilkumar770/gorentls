'use server';

import { createClient } from '@supabase/supabase-js';
import { headers } from 'next/headers';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  return createClient(supabaseUrl, supabaseKey);
}

/**
 * Server Action to generate a password recovery link or login magic link.
 * This runs on the server using the service role key, bypassing SMTP issues.
 */
export async function generateRecoveryLinkAction(email: string, type: 'reset' | 'login') {
  if (!email || !email.trim()) {
    throw new Error('Email is required');
  }

  const supabase = getSupabaseAdminClient();
  const cleanEmail = email.trim().toLowerCase();

  try {
    // Dynamically retrieve origin from incoming request headers to support any Vercel URL
    const headersList = await headers();
    const host = headersList.get('host') || 'localhost:3000';
    const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
    let origin = `${protocol}://${host}`;

    if (host.includes('gorentls.com')) {
      origin = 'https://www.gorentls.com';
    }

    // Generate recovery or magic login link using Supabase Admin Auth API
    if (type === 'reset') {
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent('/reset-password')}`;
      
      const { data, error } = await supabase.auth.admin.generateLink({
        type: 'recovery',
        email: cleanEmail,
        options: {
          redirectTo: redirectTo
        }
      });

      if (error) {
        throw error;
      }

      return {
        success: true,
        link: data.properties?.action_link || null,
        message: 'Recovery link generated successfully!'
      };
    } else {
      // Magic login link
      const redirectTo = `${origin}/auth/callback`;
      
      const { data, error } = await supabase.auth.admin.generateLink({
        type: 'magiclink',
        email: cleanEmail,
        options: {
          redirectTo: redirectTo
        }
      });

      if (error) {
        throw error;
      }

      return {
        success: true,
        link: data.properties?.action_link || null,
        message: 'Login link generated successfully!'
      };
    }
  } catch (err: unknown) {
    const error = err as Error;
    console.error(`[generateRecoveryLinkAction] failed for ${cleanEmail}:`, error);
    throw new Error(error.message || 'Failed to generate link');
  }
}
