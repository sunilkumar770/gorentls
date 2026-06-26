// src/app/api/auth/verify-turnstile/route.ts
import { NextResponse, type NextRequest } from 'next/server';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { token } = body;

    if (!token) {
      return NextResponse.json({ success: false, error: 'Token is required' }, { status: 400 });
    }

    const secretKey = process.env.TURNSTILE_SECRET_KEY;

    // Sandbox / dev bypass if no key is configured
    if (!secretKey) {
      console.log('[Turnstile] Secret key not configured. Bypassing check in development mode.');
      return NextResponse.json({ success: true, mode: 'bypass' });
    }

    const ip = (request as any).ip || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || '';

    // Verify token with Cloudflare API
    const verifyResponse = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        secret: secretKey,
        response: token,
        remoteip: ip,
      }),
    });

    const verifyData = await verifyResponse.json();

    if (verifyData.success) {
      return NextResponse.json({ success: true });
    } else {
      console.warn('[Turnstile] Verification failed:', verifyData['error-codes']);
      return NextResponse.json({ success: false, error: 'Failed captcha challenge verification' }, { status: 400 });
    }
  } catch (error: any) {
    console.error('[Turnstile] Verification error:', error);
    return NextResponse.json({ success: false, error: 'Internal verification error' }, { status: 500 });
  }
}
