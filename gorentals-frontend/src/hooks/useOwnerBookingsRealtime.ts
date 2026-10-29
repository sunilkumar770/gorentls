// src/hooks/useOwnerBookingsRealtime.ts
'use client';

import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface BookingEvent {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  booking: {
    id: string;
    listing_id: string;
    rental_amount: number;
    total_amount: number;
    status: string;
    created_at: string;
    start_date: string;
    end_date: string;
  };
}

export interface UseOwnerBookingsRealtimeResult {
  connected: boolean;
  reason?: 'ONBOARDING_NOT_APPROVED' | 'NO_PUBLISHED_LISTINGS' | 'DISABLED' | 'CONNECTED';
}

/**
 * Pure helper function to determine if a store/owner is compliant to open a realtime channel
 */
export function evaluateRealtimeChannelEligibility(
  listingCount: number,
  onboardingStatus?: string,
  enabled: boolean = true
): UseOwnerBookingsRealtimeResult {
  if (onboardingStatus && onboardingStatus !== 'APPROVED') {
    return { connected: false, reason: 'ONBOARDING_NOT_APPROVED' };
  }
  if (listingCount <= 0) {
    return { connected: false, reason: 'NO_PUBLISHED_LISTINGS' };
  }
  if (!enabled) {
    return { connected: false, reason: 'DISABLED' };
  }
  return { connected: true, reason: 'CONNECTED' };
}

export function useOwnerBookingsRealtime(
  listingIds: string[] = [],
  enabled: boolean = true,
  onBookingEvent?: (event: BookingEvent) => void,
  options?: {
    onboardingStatus?: string;
    publishedListingCount?: number;
  }
): UseOwnerBookingsRealtimeResult {
  const onBookingEventRef = useRef(onBookingEvent);
  const [connectionStatus, setConnectionStatus] = useState<UseOwnerBookingsRealtimeResult>(() => {
    const count = options?.publishedListingCount ?? listingIds.length;
    return evaluateRealtimeChannelEligibility(count, options?.onboardingStatus, enabled);
  });

  // Keep callback reference updated to avoid re-triggering effect
  useEffect(() => {
    onBookingEventRef.current = onBookingEvent;
  }, [onBookingEvent]);

  // Create a stable string key from the array values to avoid infinite reconnect loops
  const listingIdsKey = listingIds.join(',');
  const onboardingStatus = options?.onboardingStatus;
  const publishedListingCount = options?.publishedListingCount ?? listingIds.length;

  useEffect(() => {
    // 1. Guard check: Must be APPROVED onboarding
    if (onboardingStatus && onboardingStatus !== 'APPROVED') {
      setConnectionStatus({ connected: false, reason: 'ONBOARDING_NOT_APPROVED' });
      return;
    }

    // 2. Guard check: Must have at least 1 published listing
    if (publishedListingCount <= 0 || listingIds.length === 0) {
      setConnectionStatus({ connected: false, reason: 'NO_PUBLISHED_LISTINGS' });
      return;
    }

    // 3. Guard check: Enabled flag
    if (!enabled) {
      setConnectionStatus({ connected: false, reason: 'DISABLED' });
      return;
    }

    // Create a unique channel for this owner's realtime session
    const channel = supabase
      .channel(`owner-bookings-${Date.now()}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'bookings',
        },
        (payload) => {
          const booking = (payload.new || payload.old) as any;
          if (!booking) return;

          // Client-side filtering by listingIds
          if (listingIds.includes(booking.listing_id)) {
            onBookingEventRef.current?.({
              eventType: payload.eventType as any,
              booking,
            });
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setConnectionStatus({ connected: true, reason: 'CONNECTED' });
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          setConnectionStatus({ connected: false });
        }
      });

    return () => {
      supabase.removeChannel(channel);
      setConnectionStatus({ connected: false });
    };
  }, [listingIdsKey, enabled, onboardingStatus, publishedListingCount]);

  // Synchronous guard evaluation
  if (onboardingStatus && onboardingStatus !== 'APPROVED') {
    return { connected: false, reason: 'ONBOARDING_NOT_APPROVED' };
  }
  if (publishedListingCount <= 0 || listingIds.length === 0) {
    return { connected: false, reason: 'NO_PUBLISHED_LISTINGS' };
  }
  if (!enabled) {
    return { connected: false, reason: 'DISABLED' };
  }

  return connectionStatus;
}
