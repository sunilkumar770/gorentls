// src/app/(public)/loading.tsx
'use client';

import React from 'react';

export default function PublicLoading() {
  return (
    <div className="flex-1 min-h-screen w-full flex flex-col items-center justify-center bg-background">
      {/* Premium CSS Keyframe Spinner */}
      <div className="relative flex items-center justify-center">
        <div
          className="h-12 w-12 rounded-full border-4 border-border-subtle"
          style={{
            borderTopColor: 'var(--color-brand-600, #7c3aed)',
            animation: 'spin 0.8s linear infinite',
          }}
        />
      </div>
      <style>{`
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
