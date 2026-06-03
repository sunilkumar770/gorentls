// src/components/providers/AnalyticsTracker.tsx
'use client';

import { useEffect, Suspense } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { initAnalytics, trackPageView } from '@/lib/analytics';

function TrackerContent() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Initialize analytics scripts once on mount
  useEffect(() => {
    initAnalytics();
  }, []);

  // Track page views on route transitions
  useEffect(() => {
    if (!pathname) return;
    const searchString = searchParams?.toString() ? `?${searchParams.toString()}` : '';
    trackPageView(pathname + searchString);
  }, [pathname, searchParams]);

  return null;
}

export function AnalyticsTracker() {
  return (
    <Suspense fallback={null}>
      <TrackerContent />
    </Suspense>
  );
}
