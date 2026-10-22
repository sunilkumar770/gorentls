// src/components/dashboard/DashboardRealtimeRefresher.tsx
'use client';

import { useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { supabase } from '@/lib/supabase';

interface DashboardRealtimeRefresherProps {
  userId?: string;
}

export function DashboardRealtimeRefresher({ userId }: DashboardRealtimeRefresherProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // 1. Toast notification on redirect from KYC submission
  useEffect(() => {
    if (searchParams.get('kyc_submitted') === 'true') {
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

  // 2. Real-time Supabase subscription + Focus and 60-second polling
  useEffect(() => {
    if (!userId) return;

    // Refresh on window focus
    const handleFocus = () => {
      router.refresh();
    };

    window.addEventListener('focus', handleFocus);

    // Refresh on 60-second interval
    const intervalId = setInterval(() => {
      router.refresh();
    }, 60_000);

    // Supabase Realtime Channel listening for updates to owner_kyc_applications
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
            router.refresh();
          }
        )
        .subscribe();
    } catch (err) {
      console.warn('[DashboardRealtimeRefresher] Realtime channel subscription warning:', err);
    }

    return () => {
      window.removeEventListener('focus', handleFocus);
      clearInterval(intervalId);
      if (channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [userId, router]);

  return null;
}
