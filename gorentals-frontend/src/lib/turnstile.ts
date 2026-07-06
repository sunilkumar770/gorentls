export async function verifyTurnstileToken(token: string, remoteIp?: string) {
  const secretKey = process.env.TURNSTILE_SECRET_KEY;
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';

  if (!secretKey) {
    if (isProd) {
      console.error('[Turnstile] CRITICAL CONFIG ERROR: Turnstile secret key is missing in production — failing closed');
      return { success: false, errorCodes: ['missing-secret-key'] };
    }
    console.warn('[Turnstile] Secret key not configured — bypassing in development mode');
    return { success: true, mode: 'bypass' };
  }

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      secret: secretKey,
      response: token,
      remoteip: remoteIp,
    }),
  });

  const data = await res.json();
  return {
    success: !!data.success,
    errorCodes: data['error-codes'] || [],
  };
}
