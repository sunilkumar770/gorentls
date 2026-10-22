// File: gorentals-frontend/src/app/global-error.tsx
'use client';

import React, { useEffect } from 'react';

export interface GlobalErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  useEffect(() => {
    console.error('[GlobalError Boundary] Uncaught root layout exception:', {
      message: error?.message,
      digest: error?.digest,
      timestamp: new Date().toISOString(),
    });
  }, [error]);

  const handleHardReload = () => {
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  return (
    <html lang="en-IN">
      <body
        className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6 antialiased"
        style={{
          minHeight: '100vh',
          backgroundColor: '#020617',
          color: '#ffffff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '1.5rem',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
      >
        <main
          role="alert"
          aria-live="assertive"
          className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl space-y-5"
          style={{
            maxWidth: '28rem',
            width: '100%',
            borderRadius: '1rem',
            border: '1px solid #1e293b',
            backgroundColor: '#0f172a',
            padding: '2rem',
          }}
        >
          <div className="space-y-2">
            <span className="inline-block rounded-full bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
              System Recovery Active
            </span>
            <h1 className="text-2xl font-black tracking-tight text-white">
              Temporary Service Interruption
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              We encountered an unexpected issue while loading the application shell. Your bookings and account data remain safe.
            </p>
          </div>

          {error?.digest && (
            <div className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2 text-[11px] font-mono text-slate-400">
              Reference ID: <span className="text-slate-200">{error.digest}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="flex-1 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-400"
              style={{
                backgroundColor: '#4f46e5',
                color: '#ffffff',
                padding: '0.625rem 1rem',
                borderRadius: '0.75rem',
                fontWeight: 700,
                border: 'none',
                cursor: 'pointer',
              }}
            >
              Retry Connection
            </button>
            <button
              type="button"
              onClick={handleHardReload}
              className="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-500"
              style={{
                backgroundColor: '#1e293b',
                color: '#e2e8f0',
                padding: '0.625rem 1rem',
                borderRadius: '0.75rem',
                fontWeight: 600,
                border: '1px solid #334155',
                cursor: 'pointer',
              }}
            >
              Reload Homepage
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
