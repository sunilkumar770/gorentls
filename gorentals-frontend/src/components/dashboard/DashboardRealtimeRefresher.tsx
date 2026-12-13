// src/components/dashboard/DashboardRealtimeRefresher.tsx
'use client';

import { Suspense, useEffect, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { supabase } from '@/lib/supabase';

interface DashboardRealtimeRefresherProps {
  userId?: string;
}

const MIN_COOLDOWN_MS = 15_000;
const REALTIME_DEBOUNCE_MS = 500;

function DashboardRealtimeRefresherInner({ userId }: DashboardRealtimeRefresherProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const kycToastShownRef = useRef(false);
  const lastRefreshRef = useRef<number>(0);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 1. Toast notification on redirect from KYC submission (guarded to fire once)
  useEffect(() => {
    if (searchParams.get('kyc_submitted') === 'true' && !kycToastShownRef.current) {
      kycToastShownRef.current = true;
      toast.success('Store KYC submitted successfully! Our compliance team is reviewing it.', {
        id: 'kyc-submitted-toast',
        duration: 5000,
      });

      // Clean up search param from URL cleanly without full page reload
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.delete('kyc_submitted');
        window.history.replaceState({}, '', url.pathname + (url.search ? url.search : ''));
      }
    }
  }, [searchParams]);

  // 2. Real-time Supabase subscription + Visibility/cooldown + 60-second visible polling
  useEffect(() => {
    if (!userId) return;

    const triggerRefreshWithCooldown = () => {
      const now = Date.now();
      if (now - lastRefreshRef.current < MIN_COOLDOWN_MS) return;
      lastRefreshRef.current = now;
      router.refresh();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerRefreshWithCooldown();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Refresh on 60-second interval only while tab is visible
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        lastRefreshRef.current = Date.now();
        router.refresh();
      }
    }, 60_000);

    // Debounced Supabase Realtime listener for owner_kyc_applications
    let channel: any = null;
    try {
      channel = supabase
        .channel(`owner_kyc_realtime:${userId}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'owner_kyc_applications',
            filter: `user_id=eq.${userId}`,
          },
          () => {
            if (debounceTimerRef.current) {
              clearTimeout(debounceTimerRef.current);
            }
            debounceTimerRef.current = setTimeout(() => {
              debounceTimerRef.current = null;
              lastRefreshRef.current = Date.now();
              router.refresh();
            }, REALTIME_DEBOUNCE_MS);
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('[DashboardRealtimeRefresher] Realtime channel subscription warning:', err);
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(intervalId);
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [userId, router]);

  return null;
}

export function DashboardRealtimeRefresher(props: DashboardRealtimeRefresherProps) {
  return (
    <Suspense fallback={null}>
      <DashboardRealtimeRefresherInner {...props} />
    </Suspense>
  );
}
