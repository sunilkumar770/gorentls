'use client';

import { useState, useEffect, useCallback } from 'react';
import { getEscrowSummary } from '@/app/actions/escrow';
import { supabase } from '@/lib/supabase';

export interface EscrowSummary {
  bookingId: string;
  bookingStatus: string;
  escrowStatus: string;
  advanceAmount: number;
  remainingAmount: number;
  platformFee: number;
  gstAmount: number;
  totalCollected: number;
  tdsAmount: number;
  tcsAmount: number;
  disputeWindowEndsAt: string | null;
}

export function useEscrow(bookingId: string) {
  const [escrow, setEscrow] = useState<EscrowSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  
  // 1. Initial fetch via Server Action
  useEffect(() => {
    let isMounted = true;
    setIsLoading(true);
    getEscrowSummary(bookingId)
      .then((data) => {
        if (isMounted) setEscrow(data);
      })
      .catch((err) => {
        console.error('Failed to fetch escrow summary:', err);
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => { isMounted = false; };
  }, [bookingId]);
  
  // 2. Refresh helper
  const refresh = useCallback(() => {
    setIsLoading(true);
    getEscrowSummary(bookingId)
      .then(setEscrow)
      .catch((err) => console.error('Failed to refresh escrow:', err))
      .finally(() => setIsLoading(false));
  }, [bookingId]);

  // 3. Real-time updates via Supabase Realtime channel
  useEffect(() => {
    const channel = supabase
      .channel(`booking-escrow:${bookingId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bookings',
          filter: `id=eq.${bookingId}`,
        },
        () => {
          refresh();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [bookingId, refresh]);
  
  return { escrow, isLoading, refresh };
}

