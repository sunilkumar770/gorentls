import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { checkRateLimit } from '@/utils/rateLimiter';
import { verifyTurnstileToken } from '@/lib/turnstile';

const ContactPayloadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters.')
    .max(120, 'Full name must be at most 120 characters.'),
  email: z
    .string()
    .trim()
    .email('Please provide a valid email address.')
    .max(254, 'Email address is too long.'),
  message: z
    .string()
    .trim()
    .min(10, 'Message must be at least 10 characters.')
    .max(3000, 'Message must be at most 3000 characters.'),
  turnstileToken: z.string().trim().optional(),
});

function isMissingContactTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

export async function POST(req: NextRequest) {
  try {
    const ip =
      req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      req.headers.get('x-real-ip')?.trim() ||
      'anonymous';

    const rateLimit = await checkRateLimit(ip, undefined, '/api/contact');
    if (rateLimit.isBlocked) {
      return NextResponse.json(
        {
          error: 'Too Many Requests',
          message: 'Too many contact submissions. Please try again later.',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(Math.max(1, rateLimit.retryAfterSeconds)) },
        }
      );
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const parsed = ContactPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: 'Validation Failed',
          message: parsed.error.issues[0]?.message || 'Please check your contact form inputs.',
        },
        { status: 400 }
      );
    }

    const { name, email, message, turnstileToken } = parsed.data;

    if (process.env.TURNSTILE_SECRET_KEY) {
      if (!turnstileToken) {
        return NextResponse.json(
          { error: 'Security Verification Required', message: 'Please complete the security verification.' },
          { status: 400 }
        );
      }

      const tsResult = await verifyTurnstileToken(turnstileToken, ip === 'anonymous' ? undefined : ip);
      if (!tsResult.success) {
        return NextResponse.json(
          { error: 'Verification Failed', message: 'Security verification failed. Please try again.' },
          { status: 400 }
        );
      }
    }

    const referenceId = crypto.randomUUID();
    const userAgent = req.headers.get('user-agent')?.slice(0, 512) || null;
    const admin = getSupabaseAdminClient();

    const { data: inserted, error: insertError } = await admin
      .from('contact_messages')
      .insert({
        id: referenceId,
        name,
        email,
        message,
        ip_address: ip === 'anonymous' ? null : ip,
        user_agent: userAgent,
      })
      .select('id')
      .maybeSingle();

    if (insertError) {
      if (isMissingContactTableError(insertError)) {
        console.info(
          JSON.stringify({
            event: 'contact_message_fallback',
            referenceId,
            reason: 'table_unavailable',
            nameLength: name.length,
            messageLength: message.length,
            timestamp: new Date().toISOString(),
          })
        );
        return NextResponse.json({ success: true, referenceId }, { status: 200 });
      }

      console.error('[POST /api/contact] Database insert failed:', insertError.code || 'UNKNOWN');
      return NextResponse.json(
        { error: 'Internal Server Error', message: 'Unable to submit your message right now. Please try again shortly.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      { success: true, referenceId: inserted?.id || referenceId },
      { status: 200 }
    );
  } catch (err) {
    console.error('[POST /api/contact] Unexpected error:', err instanceof Error ? err.message : 'unknown');
    return NextResponse.json(
      { error: 'Internal Server Error', message: 'Unable to submit your message right now.' },
      { status: 500 }
    );
  }
}
