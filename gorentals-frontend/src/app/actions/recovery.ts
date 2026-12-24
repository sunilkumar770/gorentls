'use server';

import { getSupabaseAdminClient } from '@/lib/supabase';
import { headers } from 'next/headers';
import { getSafeOrigin } from '@/utils/origin';
import { checkRateLimit } from '@/utils/rateLimiter';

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

    // Whitelist origin to prevent Host Header Injection attacks
    const headersList = await headers();
    const host = headersList.get('host');
    const origin = getSafeOrigin(host);

    // Rate Limit: Restrict excessive password recovery / login link generation attempts
    const forwarded = headersList.get('x-forwarded-for');
    const ip = (forwarded ? forwarded.split(',')[0].trim() : null) || headersList.get('x-real-ip') || '127.0.0.1';
    const rateCheck = await checkRateLimit(ip, cleanEmail, '/forgot-password');
    if (rateCheck.isBlocked) {
      throw new Error('Too many recovery requests. Please wait a few minutes before trying again.');
    }

    let actionLink: string | null = null;

    // Generate recovery or magic login link using Supabase Admin Auth API
    if (type === 'reset') {
      const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent('/reset-password')}&flow=recovery`;
      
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

    // Sink outbound mail in explicit test/sink mode; fail closed when API key is missing
    if (process.env.EMAIL_SINK_MODE === 'true') {
      return {
        success: true,
        deliveryStatus: 'sunk' as const,
        message: type === 'reset' ? 'Recovery email captured by sink.' : 'Login email captured by sink.',
      };
    }

    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (!resendKey) {
      console.error('[generateRecoveryLinkAction] Email service unavailable: RESEND_API_KEY missing');
      throw new Error('Email service is currently unavailable. Please try again later.');
    }

    // Send email server-side via Resend API
    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${resendKey}`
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
      console.error('[generateRecoveryLinkAction] Resend API error:', resendRes.status, errText);
      throw new Error('Failed to send email. Please try again later.');
    }

    return {
      success: true,
      // HTTP 200/201 means accepted by the provider, not confirmed inbox delivery
      deliveryStatus: 'accepted' as const,
      message: type === 'reset' ? 'Recovery email accepted for delivery!' : 'Login email accepted for delivery!'
    };
  } catch (err: unknown) {
    const error = err as Error;
    console.error(`[generateRecoveryLinkAction] failed for ${cleanEmail}:`, error);
    throw new Error(error.message || 'Failed to generate link');
  }
}
