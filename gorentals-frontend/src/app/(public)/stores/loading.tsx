import React from 'react';

export default function StoresLoading() {
  return (
    <div className="min-h-screen bg-surface-subtle pb-24 animate-pulse">
      {/* Header Skeleton */}
      <div className="bg-surface-base py-14 px-4 border-b border-border-subtle shadow-sm">
        <div className="max-w-7xl mx-auto">
          <div className="h-3 w-28 bg-surface-raised rounded mb-4" />
          <div className="h-10 w-64 md:w-80 bg-surface-raised rounded-2xl mb-4" />
          <div className="h-5 w-96 max-w-full bg-surface-raised rounded-lg mb-8" />
          <div className="max-w-xl h-12 bg-surface-raised rounded-2xl" />
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* City Filter Tabs Skeleton */}
        <div className="flex gap-2 overflow-x-auto pb-3 mb-8">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-9 w-24 bg-surface-raised rounded-2xl shrink-0" />
          ))}
        </div>

        {/* Count Skeleton */}
        <div className="h-4 w-36 bg-surface-raised rounded mb-6" />

        {/* 6-Card Responsive Skeleton Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {[...Array(6)].map((_, i) => (
            <div
              key={i}
              className="bg-surface-base border border-border-subtle rounded-3xl p-7 flex flex-col space-y-5"
            >
              {/* Avatar + Title Skeleton */}
              <div className="flex items-start gap-4">
                <div className="w-16 h-16 bg-surface-raised rounded-2xl shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <div className="h-5 w-32 bg-surface-raised rounded-lg" />
                    <div className="h-4 w-20 bg-surface-raised rounded-full" />
                  </div>
                  <div className="h-4 w-24 bg-surface-raised rounded" />
                </div>
              </div>

              {/* Tags Skeleton */}
              <div className="flex gap-2">
                <div className="h-6 w-16 bg-surface-raised rounded-xl" />
                <div className="h-6 w-20 bg-surface-raised rounded-xl" />
                <div className="h-6 w-14 bg-surface-raised rounded-xl" />
              </div>

              {/* Stats Box Skeleton */}
              <div className="grid grid-cols-2 gap-3 p-4 bg-surface-subtle border border-border-subtle rounded-2xl">
                <div className="flex flex-col items-center space-y-1">
                  <div className="h-5 w-8 bg-surface-raised rounded" />
                  <div className="h-3 w-12 bg-surface-raised rounded" />
                </div>
                <div className="flex flex-col items-center space-y-1">
                  <div className="h-5 w-12 bg-surface-raised rounded" />
                  <div className="h-3 w-10 bg-surface-raised rounded" />
                </div>
              </div>

              {/* Button Skeleton */}
              <div className="h-11 w-full bg-surface-raised rounded-2xl mt-auto" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
