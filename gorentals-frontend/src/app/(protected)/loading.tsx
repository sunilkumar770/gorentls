// src/app/(protected)/loading.tsx
'use client';

import React from 'react';

export default function ProtectedLoading() {
  return (
    <div className="w-full min-h-[80vh] flex flex-col items-center justify-center bg-background px-6">
      {/* Dynamic Animated Core Indicator */}
      <div className="relative flex items-center justify-center">
        <div className="w-14 h-14 rounded-full border-4 border-indigo-100 dark:border-slate-800 border-t-indigo-600 animate-spin" />
        <div className="absolute w-8 h-8 rounded-full border-4 border-transparent border-t-brand-500 animate-reverse-spin" />
      </div>

      <div className="mt-6 flex flex-col items-center gap-1.5 text-center">
        <h3 className="text-sm font-bold text-text-primary uppercase tracking-widest animate-pulse">
          Establishing Secure Session
        </h3>
        <p className="text-xs font-semibold text-text-secondary">
          GoRentals Security Vault
        </p>
      </div>

      <style jsx global>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
        @keyframes reverse-spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(-360deg); }
        }
        .animate-spin {
          animation: spin 1.2s cubic-bezier(0.5, 0.1, 0.4, 0.9) infinite;
        }
        .animate-reverse-spin {
          animation: reverse-spin 0.8s ease-in-out infinite;
        }
        .animate-pulse {
          animation: pulse 1.8s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: .4; }
        }
      `}</style>
    </div>
  );
}
