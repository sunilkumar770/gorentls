'use server';

import { revalidatePath } from 'next/cache';
import { getSupabaseAdminClient } from '@/lib/supabase';
import { verifyActiveSession, isValidUUID } from '@/lib/auth/verifyActiveSession';
import type { FleetSummary, FleetUnitItem } from '@/components/availability/types';

export interface FleetUnitInput {
  unitLabel: string;
  registrationNumber?: string | null;
  permitType?: string | null;
  permitExpiry?: string | null;
  insuranceExpiry?: string | null;
  fitnessExpiry?: string | null;
  notes?: string | null;
}

export interface FleetUnitsResult<T = unknown> {
  success?: boolean;
  data?: T;
  error?: string;
  message?: string;
}

function mapFleetUnitRow(row: any): FleetUnitItem {
  return {
    id: String(row.id),
    listingId: String(row.listing_id),
    ownerId: String(row.owner_id),
    unitLabel: String(row.unit_label || 'Vehicle Unit'),
    registrationNumber: row.registration_number ?? null,
    permitType: row.permit_type ?? 'NOT_APPLICABLE',
    permitExpiry: row.permit_expiry ?? null,
    insuranceExpiry: row.insurance_expiry ?? null,
    fitnessExpiry: row.fitness_expiry ?? null,
    verificationStatus: (row.verification_status || 'PENDING') as FleetUnitItem['verificationStatus'],
    unitStatus: (row.unit_status || 'ACTIVE') as FleetUnitItem['unitStatus'],
    notes: row.notes ?? null,
  };
}

async function assertListingOwnerOrAdmin(listingId: string) {
  const session = await verifyActiveSession();
  if (!session.ok) {
    return { ok: false as const, error: session.error, message: session.message };
  }

  if (!listingId || !isValidUUID(listingId)) {
    return { ok: false as const, error: 'INVALID_INPUT', message: 'Valid listing ID is required.' };
  }

  const adminClient = getSupabaseAdminClient();
  const { data: listing, error: listingErr } = await adminClient
    .from('listings')
    .select('id, owner_id, fleet_total_units, fleet_active_units')
    .eq('id', listingId)
    .maybeSingle();

  if (listingErr || !listing) {
    return {
      ok: false as const,
      error: 'LISTING_NOT_FOUND',
      message: 'Listing could not be found.',
    };
  }

  const isAdmin = session.role === 'ADMIN' || session.role === 'SUPER_ADMIN';
  if (listing.owner_id !== session.userId && !isAdmin) {
    return {
      ok: false as const,
      error: 'PERMISSION_DENIED',
      message: 'You do not have permission to manage fleet units for this listing.',
    };
  }

  return { ok: true as const, session, adminClient, listing };
}

export async function listFleetUnitsAction(
  listingId: string
): Promise<FleetUnitsResult<{ units: FleetUnitItem[]; fleetSummary: FleetSummary }>> {
  try {
    const auth = await assertListingOwnerOrAdmin(listingId);
    if (!auth.ok) {
      return { error: auth.error, message: auth.message };
    }

    const { adminClient, listing } = auth;
    const { data, error } = await adminClient
      .from('fleet_units')
      .select(
        'id, listing_id, owner_id, unit_label, registration_number, permit_type, permit_expiry, insurance_expiry, fitness_expiry, verification_status, unit_status, notes'
      )
      .eq('listing_id', listingId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('[listFleetUnitsAction] query failed:', error);
      return {
        error: 'FLEET_LOAD_FAILED',
        message: 'Unable to load physical fleet units.',
      };
    }

    const units = (data || []).map(mapFleetUnitRow);
    const totalUnits =
      typeof listing.fleet_total_units === 'number'
        ? listing.fleet_total_units
        : units.filter((u) => u.unitStatus !== 'INACTIVE').length || 1;
    const activeUnits =
      typeof listing.fleet_active_units === 'number'
        ? listing.fleet_active_units
        : units.filter((u) => u.unitStatus === 'ACTIVE' && u.verificationStatus === 'VERIFIED').length;

    return {
      success: true,
      data: {
        units,
        fleetSummary: {
          totalUnits,
          activeUnits,
          isMultiUnit: totalUnits > 1 || activeUnits > 1 || units.length > 1,
        },
      },
    };
  } catch (err) {
    console.error('[listFleetUnitsAction] unexpected failure:', err);
    return { error: 'FLEET_LOAD_FAILED', message: 'An unexpected error occurred loading fleet units.' };
  }
}

export async function addFleetUnitAction(
  listingId: string,
  input: FleetUnitInput
): Promise<FleetUnitsResult<FleetUnitItem>> {
  try {
    const auth = await assertListingOwnerOrAdmin(listingId);
    if (!auth.ok) {
      return { error: auth.error, message: auth.message };
    }

    const label = String(input.unitLabel || '').trim();
    if (!label || label.length > 80) {
      return {
        error: 'INVALID_INPUT',
        message: 'Unit label is required and must be 80 characters or fewer.',
      };
    }

    const normalizedPlate = input.registrationNumber
      ? String(input.registrationNumber).trim().toUpperCase().replace(/\s+/g, '')
      : null;

    if (normalizedPlate && normalizedPlate.length < 4) {
      return {
        error: 'INVALID_INPUT',
        message: 'Please enter a valid vehicle registration plate.',
      };
    }

    const { adminClient, listing } = auth;
    const { data, error } = await adminClient
      .from('fleet_units')
      .insert({
        listing_id: listingId,
        owner_id: listing.owner_id,
        unit_label: label,
        registration_number: normalizedPlate,
        permit_type: input.permitType || 'NOT_APPLICABLE',
        permit_expiry: input.permitExpiry || null,
        insurance_expiry: input.insuranceExpiry || null,
        fitness_expiry: input.fitnessExpiry || null,
        verification_status: 'PENDING',
        unit_status: 'ACTIVE',
        notes: input.notes ? String(input.notes).trim().slice(0, 500) : null,
      })
      .select(
        'id, listing_id, owner_id, unit_label, registration_number, permit_type, permit_expiry, insurance_expiry, fitness_expiry, verification_status, unit_status, notes'
      )
      .maybeSingle();

    if (error) {
      console.error('[addFleetUnitAction] insert failed:', error);
      const msg = String(error.message || '').toLowerCase();
      if (error.code === '23505' || msg.includes('uq_fleet_units_reg_number')) {
        return {
          error: 'DUPLICATE_REGISTRATION_NUMBER',
          message: 'A vehicle with this registration number is already registered on GoRentls.',
        };
      }
      return { error: 'FLEET_UPDATE_FAILED', message: 'Unable to add vehicle unit.' };
    }

    revalidatePath('/owner');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/listings');

    return {
      success: true,
      data: data ? mapFleetUnitRow(data) : undefined,
      message: 'Vehicle unit added and queued for RTO verification.',
    };
  } catch (err) {
    console.error('[addFleetUnitAction] unexpected failure:', err);
    return { error: 'FLEET_UPDATE_FAILED', message: 'An unexpected error occurred adding the vehicle unit.' };
  }
}

export async function updateFleetUnitStatusAction(
  listingId: string,
  unitId: string,
  unitStatus: 'ACTIVE' | 'MAINTENANCE' | 'INACTIVE'
): Promise<FleetUnitsResult<FleetUnitItem>> {
  try {
    const auth = await assertListingOwnerOrAdmin(listingId);
    if (!auth.ok) {
      return { error: auth.error, message: auth.message };
    }

    if (!unitId || !isValidUUID(unitId)) {
      return { error: 'INVALID_INPUT', message: 'Valid unit ID is required.' };
    }

    if (!['ACTIVE', 'MAINTENANCE', 'INACTIVE'].includes(unitStatus)) {
      return { error: 'INVALID_INPUT', message: 'Invalid unit status.' };
    }

    const { adminClient } = auth;
    const { data, error } = await adminClient
      .from('fleet_units')
      .update({ unit_status: unitStatus })
      .eq('id', unitId)
      .eq('listing_id', listingId)
      .select(
        'id, listing_id, owner_id, unit_label, registration_number, permit_type, permit_expiry, insurance_expiry, fitness_expiry, verification_status, unit_status, notes'
      )
      .maybeSingle();

    if (error) {
      console.error('[updateFleetUnitStatusAction] update failed:', error);
      const msg = String(error.message || '');
      if (msg.includes('CAPACITY_BELOW_COMMITTED_BOOKINGS')) {
        return {
          error: 'CAPACITY_BELOW_COMMITTED_BOOKINGS',
          message:
            'Cannot move this vehicle out of service because doing so would drop fleet capacity below committed renter bookings.',
        };
      }
      return { error: 'FLEET_UPDATE_FAILED', message: 'Unable to update vehicle unit status.' };
    }

    revalidatePath('/owner');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/listings');

    return {
      success: true,
      data: data ? mapFleetUnitRow(data) : undefined,
    };
  } catch (err) {
    console.error('[updateFleetUnitStatusAction] unexpected failure:', err);
    return { error: 'FLEET_UPDATE_FAILED', message: 'An unexpected error occurred updating the vehicle unit.' };
  }
}

export async function removeFleetUnitAction(
  listingId: string,
  unitId: string
): Promise<FleetUnitsResult> {
  try {
    const auth = await assertListingOwnerOrAdmin(listingId);
    if (!auth.ok) {
      return { error: auth.error, message: auth.message };
    }

    if (!unitId || !isValidUUID(unitId)) {
      return { error: 'INVALID_INPUT', message: 'Valid unit ID is required.' };
    }

    const { adminClient } = auth;
    const { error } = await adminClient
      .from('fleet_units')
      .delete()
      .eq('id', unitId)
      .eq('listing_id', listingId);

    if (error) {
      console.error('[removeFleetUnitAction] delete failed:', error);
      const msg = String(error.message || '');
      if (msg.includes('CAPACITY_BELOW_COMMITTED_BOOKINGS')) {
        return {
          error: 'CAPACITY_BELOW_COMMITTED_BOOKINGS',
          message:
            'Cannot remove this vehicle because active bookings depend on its fleet capacity.',
        };
      }
      if (error.code === '23503') {
        return {
          error: 'UNIT_HAS_BOOKING_HISTORY',
          message:
            'This vehicle has historical bookings attached. Mark it Inactive instead of deleting.',
        };
      }
      return { error: 'FLEET_UPDATE_FAILED', message: 'Unable to delete vehicle unit.' };
    }

    revalidatePath('/owner');
    revalidatePath('/dashboard');
    revalidatePath('/dashboard/listings');

    return { success: true, message: 'Vehicle unit removed from fleet.' };
  } catch (err) {
    console.error('[removeFleetUnitAction] unexpected failure:', err);
    return { error: 'FLEET_UPDATE_FAILED', message: 'An unexpected error occurred removing the vehicle unit.' };
  }
}

export async function allocateBookingUnitAction(
  bookingId: string,
  fleetUnitId: string
): Promise<FleetUnitsResult<{ bookingId: string; fleetUnitId: string; vehicleRegistrationNumber: string }>> {
  try {
    const session = await verifyActiveSession();
    if (!session.ok) {
      return { error: session.error, message: session.message };
    }

    if (!bookingId || !isValidUUID(bookingId) || !fleetUnitId || !isValidUUID(fleetUnitId)) {
      return { error: 'INVALID_INPUT', message: 'Valid booking ID and vehicle unit ID are required.' };
    }

    const adminClient = getSupabaseAdminClient();
    const { data: booking } = await adminClient
      .from('bookings')
      .select('id, listing_id')
      .eq('id', bookingId)
      .maybeSingle();

    if (!booking) {
      return { error: 'NOT_FOUND', message: 'Booking not found.' };
    }

    const auth = await assertListingOwnerOrAdmin(booking.listing_id);
    if (!auth.ok) {
      return { error: auth.error, message: auth.message };
    }

    const { data: rpcData, error: rpcError } = await adminClient.rpc('allocate_fleet_unit_to_booking', {
      p_booking_id: bookingId,
      p_fleet_unit_id: fleetUnitId,
    });

    if (rpcError || !rpcData?.success) {
      return {
        error: rpcData?.code || 'ALLOCATION_FAILED',
        message: rpcData?.message || 'Unable to assign vehicle unit to this booking.',
      };
    }

    revalidatePath('/dashboard/bookings');
    revalidatePath('/owner');

    return {
      success: true,
      data: {
        bookingId: String(rpcData.booking_id),
        fleetUnitId: String(rpcData.fleet_unit_id),
        vehicleRegistrationNumber: String(rpcData.vehicle_registration_number || ''),
      },
    };
  } catch (err) {
    console.error('[allocateBookingUnitAction] unexpected failure:', err);
    return { error: 'ALLOCATION_FAILED', message: 'An unexpected error occurred assigning the vehicle unit.' };
  }
}
