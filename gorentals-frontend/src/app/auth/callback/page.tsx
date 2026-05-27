'use client';

import { useEffect, useState, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/hooks/useAuth';
import { buildProfile } from '@/services/auth';
import { toast } from 'react-hot-toast';

/**
 * Premium Glassmorphic OAuth Callback Page
 * 
 * Safely resolves PKCE verifiers on the client-side,
 * synchronizes profiles with Supabase, handles Edge tokens,
 * and presents a breathtaking, premium UI transition.
 */
function AuthCallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { login } = useAuth();
  const [statusMessage, setStatusMessage] = useState('Initiating secure connection...');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const callbackExecuted = useRef(false);

  useEffect(() => {
    if (callbackExecuted.current) return;
    callbackExecuted.current = true;

    async function handleCallback() {
      try {
        // 1. Check for error parameters in query string or hash fragment
        const errorParam = searchParams.get('error');
        const errorDesc = searchParams.get('error_description');
        if (errorParam) {
          throw new Error(errorDesc || errorParam);
        }

        if (typeof window !== 'undefined' && window.location.hash) {
          const hashParams = new URLSearchParams(window.location.hash.substring(1));
          const hashError = hashParams.get('error');
          const hashErrorDesc = hashParams.get('error_description');
          if (hashError) {
            throw new Error(hashErrorDesc || hashError);
          }
        }

        const code = searchParams.get('code');
        const nextPath = searchParams.get('next') ?? '/dashboard';

        if (!code) {
          setStatusMessage('Checking existing session...');
          // Check if session is already present
          const { data: { session } } = await supabase.auth.getSession();
          if (session) {
            setStatusMessage('Session active. Syncing profile...');
            const { data: userData } = await supabase
              .from('users')
              .select('user_type')
              .eq('id', session.user.id)
              .maybeSingle();

            const isPasswordReset = nextPath.includes('forgot-password');
            const redirectPath = (userData?.user_type === 'OWNER' && !isPasswordReset) ? '/owner' : nextPath;
            router.replace(redirectPath);
          } else {
            throw new Error('Authorization code not found in request parameters.');
          }
          return;
        }

        setStatusMessage('Exchanging authorization code...');
        // Client-side Supabase client automatically resolves PKCE using local storage code_verifier
        const { data, error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) throw exchangeError;

        if (!data.session) {
          throw new Error('Authentication succeeded but no active session was returned.');
        }

        const { session } = data;
        setStatusMessage('Synchronizing user catalog...');

        // Wait up to 2.5s for the handle_new_user trigger to populate public.users
        let userRecord = null;
        for (let i = 0; i < 5; i++) {
          const { data: userData } = await supabase
            .from('users')
            .select('id, email, full_name, user_type')
            .eq('id', session.user.id)
            .maybeSingle();

          if (userData) {
            userRecord = userData;
            break;
          }
          setStatusMessage(`Syncing account records (attempt ${i + 1}/5)...`);
          await new Promise((resolve) => setTimeout(resolve, 500));
        }

        // Fallback: manually upsert if DB trigger is slow or not present
        if (!userRecord) {
          setStatusMessage('Configuring fresh user profile...');
          const googleUser = session.user;
          const fullName =
            googleUser.user_metadata?.full_name ||
            googleUser.user_metadata?.name ||
            googleUser.email?.split('@')[0] ||
            'GoRentals User';

          await supabase.from('users').upsert({
            id: googleUser.id,
            email: googleUser.email!,
            full_name: fullName,
            user_type: 'RENTER',
          }, { onConflict: 'id', ignoreDuplicates: true });

          await supabase.from('user_profiles').upsert({
            user_id: googleUser.id,
            kyc_status: 'PENDING',
          }, { onConflict: 'user_id', ignoreDuplicates: true });

          await supabase.from('user_settings').upsert({
            user_id: googleUser.id,
          }, { onConflict: 'user_id', ignoreDuplicates: true });

          userRecord = {
            id: googleUser.id,
            email: googleUser.email!,
            full_name: fullName,
            user_type: 'RENTER',
          };
        }

        setStatusMessage('Preparing dashboard space...');

        // Fetch the complete profile details
        const { data: profileData } = await supabase
          .from('users')
          .select('*, user_profiles(*)')
          .eq('id', session.user.id)
          .single();

        const profile = buildProfile(profileData || {
          id: session.user.id,
          email: session.user.email,
          full_name: userRecord.full_name,
          user_type: userRecord.user_type,
        });

        // Set state, safeStorage, and httpOnly cookies in client
        login(session.access_token, profile);

        setStatusMessage('Welcome! Redirecting...');
        toast.success('Signed in successfully!');
        
        const isPasswordReset = nextPath.includes('forgot-password');
        const redirectPath = (userRecord.user_type === 'OWNER' && !isPasswordReset) ? '/owner' : nextPath;
        setTimeout(() => {
          router.replace(redirectPath);
        }, 300);
      } catch (err) {
        const error = err instanceof Error ? err : new Error(String(err));
        console.error('[auth/callback] Error during OAuth callback:', error);
        setErrorMessage(error.message || 'Verification failed');
        toast.error(error.message || 'Verification failed');
        setTimeout(() => {
          router.replace(`/login?error=oauth_failed&message=${encodeURIComponent(error.message || 'Verification failed')}`);
        }, 3000);
      }
    }

    handleCallback();
  }, [searchParams, router, login]);

  return (
    <div className="relative flex flex-col items-center justify-center min-h-screen overflow-hidden bg-gradient-to-tr from-slate-950 via-slate-900 to-indigo-950 text-white font-sans">
      {/* Decorative ambient glowing circles */}
      <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-primary/20 rounded-full blur-[128px] animate-pulse pointer-events-none" />
      <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-violet-600/10 rounded-full blur-[128px] animate-pulse pointer-events-none" />

      {/* Premium Glassmorphic Container */}
      <div className="relative z-10 w-full max-w-md px-8 py-10 mx-4 border border-white/10 rounded-3xl bg-white/[0.03] backdrop-blur-2xl shadow-2xl transition-all duration-300">
        
        {/* Glowing border top accent */}
        <div className="absolute top-0 left-10 right-10 h-[2px] bg-gradient-to-r from-transparent via-violet-500/50 to-transparent pointer-events-none" />

        <div className="flex flex-col items-center text-center">
          {/* Logo or Brand Mark */}
          <div className="flex items-center justify-center w-16 h-16 mb-6 rounded-2xl bg-gradient-to-tr from-violet-600 to-indigo-600 shadow-lg shadow-indigo-500/20">
            <svg
              className="w-8 h-8 text-white"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2.5}
                d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
              />
            </svg>
          </div>

          <h2 className="text-2xl font-bold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white to-gray-300 mb-2">
            Secure Authentication
          </h2>
          
          <p className="text-sm font-medium text-gray-400 max-w-xs mb-8">
            Verifying your credentials and establishing a secure session with GoRentals.
          </p>

          {/* Glowing Animated Spinner */}
          {!errorMessage ? (
            <div className="relative flex items-center justify-center w-16 h-16 mb-8">
              {/* Outer glow ring */}
              <div className="absolute inset-0 rounded-full border border-violet-500/20 animate-ping" />
              {/* Inner active spinner */}
              <svg
                className="animate-spin h-10 w-10 text-violet-400"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                />
              </svg>
            </div>
          ) : (
            <div className="flex items-center justify-center w-16 h-16 mb-8 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-400">
              <svg
                className="w-8 h-8"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
          )}

          {/* Dynamic Status / Error Label */}
          <div className="h-6">
            <p className={`text-sm font-semibold tracking-wide transition-colors duration-200 ${
              errorMessage ? 'text-rose-400' : 'text-indigo-300'
            }`}>
              {errorMessage ? `Error: ${errorMessage}` : statusMessage}
            </p>
          </div>

          {errorMessage && (
            <p className="mt-2 text-xs text-rose-400/80">
              Redirecting you to the sign-in screen...
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={
      <div className="relative flex flex-col items-center justify-center min-h-screen bg-gradient-to-tr from-slate-950 via-slate-900 to-indigo-950 text-white font-sans">
        <div className="w-10 h-10 rounded-full border-4 border-white/10 border-t-violet-400 animate-spin" />
      </div>
    }>
      <AuthCallbackContent />
    </Suspense>
  );
}
