// src/app/api/auth/verify-turnstile/route.ts
import { NextResponse, type NextRequest } from 'next/server';
import { verifyTurnstileToken } from '@/lib/turnstile';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { token } = body;

    if (!token) {
      return NextResponse.json({ success: false, error: 'Token is required' }, { status: 400 });
    }

    const ip = (request as any).ip || request.headers.get('x-forwarded-for')?.split(',')[0].trim() || undefined;
    const verifyResult = await verifyTurnstileToken(token, ip);

    if (verifyResult.success) {
      return NextResponse.json({ success: true });
    } else {
      console.warn('[Turnstile] Verification failed:', verifyResult.errorCodes);
      return NextResponse.json({ success: false, error: 'Failed captcha challenge verification' }, { status: 400 });
    }
  } catch (error: any) {
    console.error('[Turnstile] Verification error:', error);
    return NextResponse.json({ success: false, error: 'Internal verification error' }, { status: 500 });
  }
}
