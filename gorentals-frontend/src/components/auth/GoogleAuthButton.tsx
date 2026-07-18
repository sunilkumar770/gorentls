'use client';

import { useState } from 'react';
import { toast } from 'react-hot-toast';
import { signInWithGoogle } from '@/services/auth';

interface GoogleAuthButtonProps {
  /** Label to show on the button */
  label?: string;
  /** Optional extra class names */
  className?: string;
  /** Optional target role for sign in/up */
  role?: string;
}

/**
 * GoogleAuthButton
 *
 * A polished "Continue with Google" button that triggers Supabase OAuth.
 * The user will be redirected to Google, then back to /auth/callback.
 */
export default function GoogleAuthButton({
  label = 'Continue with Google',
  className = '',
  role,
}: GoogleAuthButtonProps) {
  const [loading, setLoading] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    const { error } = await signInWithGoogle(role);
    if (error) {
      toast.error(error);
      setLoading(false);
    }
    // On success, the browser is redirecting away — keep loading state until redirect
  };

  return (
    <button
      type="button"
      onClick={handleGoogleSignIn}
      disabled={loading}
      className={`
        relative w-full flex items-center justify-center gap-3
        px-5 py-3.5 rounded-2xl font-semibold text-sm
        bg-white dark:bg-gray-900
        text-gray-800 dark:text-gray-100
        border border-gray-200 dark:border-gray-700
        shadow-sm hover:shadow-md
        transition-all duration-200
        hover:border-gray-300 dark:hover:border-gray-600
        active:scale-[0.98]
        disabled:opacity-60 disabled:cursor-not-allowed disabled:scale-100
        ${className}
      `}
    >
      {/* Google Logo SVG */}
      {loading ? (
        <svg
          className="animate-spin h-5 w-5 text-gray-500"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
          />
        </svg>
      ) : (
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          aria-hidden="true"
          className="h-5 w-5 shrink-0"
        >
          <path
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            fill="#4285F4"
          />
          <path
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            fill="#34A853"
          />
          <path
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
            fill="#FBBC05"
          />
          <path
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
            fill="#EA4335"
          />
        </svg>
      )}
      <span>{loading ? 'Redirecting…' : label}</span>
    </button>
  );
}
