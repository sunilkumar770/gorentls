'use server';

import { createClient } from '@supabase/supabase-js';
import { headers } from 'next/headers';

function getSupabaseAdminClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseKey) {
    throw new Error('Service role key is missing. Admin client cannot initialize.');
  }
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

  const cleanEmail = email.trim().toLowerCase();

  try {
    const supabase = getSupabaseAdminClient();

    // Dynamically retrieve origin from incoming request headers to support any Vercel URL
    const headersList = await headers();
    const host = headersList.get('host') || 'localhost:3000';
    const protocol = host.includes('localhost') || host.includes('127.0.0.1') ? 'http' : 'https';
    let origin = `${protocol}://${host}`;

    if (host.includes('gorentls.com')) {
      origin = 'https://www.gorentls.com';
    }

    let actionLink: string | null = null;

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

      if (error) throw error;
      actionLink = data.properties?.action_link || null;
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

      if (error) throw error;
      actionLink = data.properties?.action_link || null;
    }

    if (!actionLink) {
      throw new Error('Failed to generate action link');
    }

    // Send email server-side via Resend API
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`
      },
      body: JSON.stringify({
        from: 'GoRentls <noreply@gorentls.com>',
        to: cleanEmail,
        subject: type === 'reset' ? 'Reset your GoRentls password' : 'Log in to GoRentls',
        html: type === 'reset' 
          ? `<p>You requested a password reset. Click the link below to set a new password:</p><p><a href="${actionLink}">Reset Password</a></p>`
          : `<p>Click the link below to log in to your GoRentls account:</p><p><a href="${actionLink}">Log In</a></p>`
      })
    });

    if (!resendRes.ok) {
      const errText = await resendRes.text();
      console.error('[generateRecoveryLinkAction] Resend API error:', errText);
      throw new Error('Failed to send email. Please try again later.');
    }

    return {
      success: true,
      message: type === 'reset' ? 'Recovery email sent successfully!' : 'Login email sent successfully!'
    };
  } catch (err: unknown) {
    const error = err as Error;
    console.error(`[generateRecoveryLinkAction] failed for ${cleanEmail}:`, error);
    throw new Error(error.message || 'Failed to generate link');
  }
}
