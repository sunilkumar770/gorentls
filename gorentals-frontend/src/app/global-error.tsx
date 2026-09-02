'use client';

import React, { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-950 text-slate-50 flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center space-y-6 shadow-2xl">
          <div className="w-16 h-16 bg-red-500/10 border border-red-500/20 text-red-400 rounded-2xl flex items-center justify-center mx-auto text-2xl font-black">
            !
          </div>
          <div className="space-y-2">
            <h1 className="text-2xl font-black tracking-tight text-white">Application Fatal Error</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              A critical system error occurred at the application root level. We apologize for the interruption.
            </p>
            {error.digest && (
              <p className="text-[10px] text-slate-500 font-mono mt-1">
                Digest: {error.digest}
              </p>
            )}
          </div>
          <div className="flex gap-3 justify-center pt-2">
            <button
              onClick={() => reset()}
              className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-full text-xs uppercase tracking-wider transition-all shadow-md active:scale-95"
            >
              Try Again
            </button>
            <button
              onClick={() => { window.location.href = '/'; }}
              className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-full text-xs uppercase tracking-wider transition-all border border-slate-700 active:scale-95"
            >
              Go Home
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
