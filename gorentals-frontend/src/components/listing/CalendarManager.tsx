'use client';

import React from 'react';
import { AvailabilityManager } from '@/components/availability';

export interface CalendarManagerProps {
  listingId: string;
  className?: string;
}

/**
 * Backward-compatible wrapper delegating to the high-trust Availability Command Center.
 */
export default function CalendarManager({ listingId, className = '' }: CalendarManagerProps) {
  return (
    <AvailabilityManager
      initialListingId={listingId}
      className={className}
    />
  );
}

export { CalendarManager };
