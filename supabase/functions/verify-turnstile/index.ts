// Supabase Edge Function: verify-turnstile
import "@supabase/functions-js/edge-runtime.d.ts";

function getAllowedOrigin(incomingOrigin: string | null): string {
  const configuredAppUrl = Deno.env.get('APP_URL') || '';
  const configuredVercelUrl = Deno.env.get('VERCEL_URL') ? `https://${Deno.env.get('VERCEL_URL')}` : '';
  const allowed = [
    configuredAppUrl,
    configuredVercelUrl,
    'https://www.gorentls.com',
    'https://gorentls.com',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ].filter(Boolean);

  if (incomingOrigin && allowed.includes(incomingOrigin)) {
    return incomingOrigin;
  }
  return configuredAppUrl || 'https://www.gorentls.com';
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin');
  const allowedOrigin = getAllowedOrigin(origin);

  // Restricted CORS Headers (never wildcard '*')
  const corsHeaders = {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };

  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const { token } = await req.json();

    if (!token) {
      return new Response(
        JSON.stringify({ success: false, error: 'Token is required' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const secretKey = Deno.env.get('TURNSTILE_SECRET_KEY') ?? '';
    const formData = new URLSearchParams();
    formData.append('secret', secretKey);
    formData.append('response', token);

    const clientIp = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0].trim();
    if (clientIp) {
      formData.append('remoteip', clientIp);
    }

    const result = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
    });

    const outcome = await result.json();

    if (!outcome.success) {
      return new Response(
        JSON.stringify({ success: false, error: 'Bot verification failed', errorCodes: outcome['error-codes'] || [] }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ success: true, message: 'Turnstile verification passed' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal error';
    return new Response(
      JSON.stringify({ success: false, error: message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
