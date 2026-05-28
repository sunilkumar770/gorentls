// src/hooks/useOwnerBookingsRealtime.ts
'use client';

import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';

interface BookingEvent {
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

export function useOwnerBookingsRealtime(
  listingIds: string[],
  enabled: boolean,
  onBookingEvent: (event: BookingEvent) => void
) {
  const onBookingEventRef = useRef(onBookingEvent);
  
  // Keep callback reference updated to avoid re-triggering effect
  useEffect(() => {
    onBookingEventRef.current = onBookingEvent;
  }, [onBookingEvent]);

  // Create a stable string key from the array values to avoid infinite reconnect loops
  const listingIdsKey = listingIds.join(',');

  useEffect(() => {
    if (!enabled || listingIds.length === 0) return;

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
            onBookingEventRef.current({
              eventType: payload.eventType as any,
              booking,
            });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [listingIdsKey, enabled]);
}
