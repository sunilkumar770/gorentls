// src/services/availability.ts — SERVER ACTION INTEGRATED ACCESS
import { AvailabilityResponse } from '@/types';
import { 
  getAvailabilityAction, 
  blockDatesAction, 
  unblockDatesAction 
} from '@/app/actions/availability';
import {
  listFleetUnitsAction,
  addFleetUnitAction,
  updateFleetUnitStatusAction,
  removeFleetUnitAction,
  allocateBookingUnitAction,
  type FleetUnitInput,
} from '@/app/actions/fleetUnits';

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
  note?: string,
  options?: { unitsBlocked?: number; fleetUnitId?: string | null }
): Promise<void> {
  const result = await blockDatesAction(listingId, startDate, endDate, reason, note, options);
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

export async function listFleetUnits(listingId: string) {
  const result = await listFleetUnitsAction(listingId);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
  return result.data!;
}

export async function addFleetUnit(listingId: string, input: FleetUnitInput) {
  const result = await addFleetUnitAction(listingId, input);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
  return result.data;
}

export async function updateFleetUnitStatus(
  listingId: string,
  unitId: string,
  unitStatus: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE'
) {
  const result = await updateFleetUnitStatusAction(listingId, unitId, unitStatus);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
  return result.data;
}

export async function removeFleetUnit(listingId: string, unitId: string) {
  const result = await removeFleetUnitAction(listingId, unitId);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
}

export async function allocateBookingUnit(bookingId: string, fleetUnitId: string) {
  const result = await allocateBookingUnitAction(bookingId, fleetUnitId);
  if (result.error) {
    const err = new Error(result.message || result.error) as AvailabilityError;
    err.code = result.error;
    throw err;
  }
  return result.data;
}

