// src/services/availability.ts — SERVER ACTION INTEGRATED ACCESS
import { AvailabilityResponse } from '@/types';
import { 
  getAvailabilityAction, 
  blockDatesAction, 
  unblockDatesAction 
} from '@/app/actions/availability';

export interface AvailabilityError extends Error {
  code?: string;
}

export async function getAvailability(listingId: string): Promise<AvailabilityResponse> {
  const result = await getAvailabilityAction(listingId);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
  return result.data || { blockedRanges: [] };
}

export async function blockDates(
  listingId: string,
  startDate: string,
  endDate: string,
  reason?: string,
  note?: string
): Promise<void> {
  const result = await blockDatesAction(listingId, startDate, endDate, reason, note);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
}

export async function unblockDates(listingId: string, blockId: string): Promise<void> {
  const result = await unblockDatesAction(listingId, blockId);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
}

