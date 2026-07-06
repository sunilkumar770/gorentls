import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) return;

    try {
      const { createClient } = await import('@supabase/supabase-js');
      const supabase = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      const { error } = await supabase.rpc('check_and_increment_rate_limit', {
        p_key: '__startup_healthcheck__',
        p_limit: 999999,
        p_window_seconds: 1,
      });

      if (error) {
        const errorMsg = `Rate limit RPC missing or failing in production database: ${error.message}`;
        console.error(`🔴 CRITICAL: ${errorMsg}`);
        
        // Scope transaction so it only alerts once to prevent cold start alert floods
        Sentry.withScope((scope) => {
          scope.setFingerprint(['rate-limit-rpc-missing']);
          scope.setLevel('fatal');
          Sentry.captureMessage(errorMsg);
        });
      } else {
        console.log('✅ Rate limit RPC check succeeded at boot.');
      }
    } catch (err: any) {
      const exceptionMsg = `Failed to verify rate limit RPC at startup: ${err.message}`;
      console.error(`🔴 CRITICAL: ${exceptionMsg}`);
      Sentry.withScope((scope) => {
        scope.setFingerprint(['rate-limit-startup-exception']);
        Sentry.captureException(err);
      });
    }
  }
}
