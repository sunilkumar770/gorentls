// src/app/(public)/loading.tsx
'use client';

import React from 'react';

export default function PublicLoading() {
  return (
    <div className="flex-1 min-h-[70vh] w-full flex flex-col items-center justify-center bg-background px-4">
      {/* Premium CSS Keyframe Spinner */}
      <div className="relative flex items-center justify-center">
        <div className="w-12 h-12 rounded-full border-4 border-muted/30 border-t-brand-600 animate-spin" />
        <div className="absolute w-6 h-6 rounded-full border-4 border-transparent border-b-indigo-400 animate-reverse-spin" />
      </div>
      
      {/* Theme Matching Micro-copy */}
      <p className="mt-5 text-sm font-semibold tracking-wide text-text-secondary animate-pulse uppercase">
        Searching Gear...
      </p>

      {/* Embedded inline keyframes for maximum rendering reliability */}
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
          animation: spin 1s linear infinite;
        }
        .animate-reverse-spin {
          animation: reverse-spin 0.6s linear infinite;
        }
        .animate-pulse {
          animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: .5; }
        }
      `}</style>
    </div>
  );
}
