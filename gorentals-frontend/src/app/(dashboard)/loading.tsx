// src/app/(dashboard)/loading.tsx
'use client';

import React from 'react';

export default function DashboardLoading() {
  return (
    <div className="space-y-8 animate-pulse w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 md:pt-8 pt-4">
      {/* Skeleton Header banner */}
      <div className="h-28 bg-surface-subtle border border-border-subtle/50 rounded-3xl p-6 flex items-center justify-between gap-6" />

      {/* KPI Stats skeleton grid */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
        {[1, 2, 3, 4, 5].map((idx) => (
          <div key={idx} className="bg-surface-subtle p-5 rounded-2xl border border-border-subtle/30 h-24" />
        ))}
      </div>

      {/* Two columns layout widgets skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4 bg-surface-subtle rounded-3xl border border-border-subtle/30 h-[380px]" />
        <div className="space-y-4 bg-surface-subtle rounded-3xl border border-border-subtle/30 h-[380px]" />
      </div>

      <style jsx global>{`
        .animate-pulse {
          animation: pulse 1.8s cubic-bezier(0.4, 0, 0.6, 1) infinite;
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: .6; }
        }
      `}</style>
    </div>
  );
}
