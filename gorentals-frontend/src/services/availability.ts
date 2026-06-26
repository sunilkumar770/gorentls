// src/services/availability.ts — CONSOLIDATED TO SPRING BOOT AUTHORITATIVE ENDPOINTS

import { AvailabilityResponse } from '@/types';
import { blockDatesAction, unblockDatesAction } from '@/app/actions/availability';

const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8080/api';

export async function getAvailability(listingId: string): Promise<AvailabilityResponse> {
  const response = await fetch(`${apiBaseUrl}/listings/${listingId}/availability`, {
    next: { revalidate: 0 } // Always get fresh data
  });

  if (!response.ok) {
    throw new Error('Failed to fetch availability from backend');
  }

  return response.json();
}

export async function blockDates(
  listingId: string,
  startDate: string,
  endDate: string,
): Promise<void> {
  const result = await blockDatesAction(listingId, startDate, endDate);
  if (result.error) {
    throw new Error(result.error);
  }
}

export async function unblockDates(listingId: string, blockId: string): Promise<void> {
  const result = await unblockDatesAction(listingId, blockId);
  if (result.error) {
    throw new Error(result.error);
  }
}
