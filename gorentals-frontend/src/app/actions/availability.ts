'use server';

import { revalidatePath } from 'next/cache';
import { getSupabaseServerClient, getSupabaseAdminClient } from '@/lib/supabase';
import { verifyActiveSession, isValidUUID } from '@/lib/auth/verifyActiveSession';
import { CANONICAL_ACTIVE_BOOKING_STATUSES } from '@/constants/bookingStatus';
import { getTodayIST } from '@/utils/dateIST';
import type {
  BlockedRange,
  DayCapacityInfo,
  FleetSummary,
  FleetUnitItem,
} from '@/components/availability/types';

export type { BlockedRange };

function isValidCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
}

const ACTIVE_BOOKING_STATUS_OR_FILTER = `status.in.(${CANONICAL_ACTIVE_BOOKING_STATUSES.join(',')}),booking_status.in.(${CANONICAL_ACTIVE_BOOKING_STATUSES.join(',')})`;

export type AvailabilityErrorCode =
  | 'SESSION_EXPIRED'
  | 'PERMISSION_DENIED'
  | 'LISTING_NOT_FOUND'
  | 'INVALID_DATE_RANGE'
  | 'INSUFFICIENT_CAPACITY'
  | 'DATE_CONFLICT'
  | 'UNIT_NOT_FOUND'
  | 'INVALID_INPUT'
  | 'AVAILABILITY_LOAD_FAILED'
  | 'AVAILABILITY_UPDATE_FAILED';

export interface AvailabilityActionResponse<T = any> {
  success?: boolean;
  data?: T;
  error?: AvailabilityErrorCode;
  message?: string;
}

/**
 * Authoritative Server Action: Load availability and blocked dates for a listing.
 * Verifies listing ownership on the server before querying blocked dates and active bookings.
 */
export async function getAvailabilityAction(
  listingId: string
): Promise<
  AvailabilityActionResponse<{
    blockedRanges: BlockedRange[];
    nextBookingDate?: string | null;
    fleetSummary?: FleetSummary;
    dailyCapacity?: Record<string, DayCapacityInfo>;
    fleetUnits?: FleetUnitItem[];
  }>
> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    const session = await verifyActiveSession();
    if (!session.ok) {
      return {
        error: session.error,
        message: session.message,
      };
    }

    const supabase = getSupabaseServerClient(session.token);

    // 1. Authorize: Verify listing exists and user owns it or is ADMIN
    let isAuthorized = false;
    let listingFound = false;
    let listingRecord: any = null;

    const { data: listing } = await supabase
      .from('listings')
      .select('owner_id, fleet_total_units, fleet_active_units')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      listingRecord = listing;
      if (listing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
        isAuthorized = true;
      }
    } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      // Fallback with admin client if user-scoped query was restricted
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: adminListing } = await adminClient
          .from('listings')
          .select('owner_id, fleet_total_units, fleet_active_units')
          .eq('id', listingId)
          .maybeSingle();

        if (adminListing) {
          listingFound = true;
          listingRecord = adminListing;
          if (adminListing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
            isAuthorized = true;
          }
        }
      } catch {
        // Fallback failed
      }
    }

    if (!listingFound) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    if (!isAuthorized) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'You are not authorized to view availability for this listing.' 
      };
    }

    const todayStr = getTodayIST();

    // Load physical fleet units and 90-day daily capacity summary when available
    let fleetUnits: FleetUnitItem[] = [];
    const unitLabelById = new Map<string, string>();
    const dailyCapacity: Record<string, DayCapacityInfo> = {};
    let hasDailyCapacity = false;

    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const unitsRes = await adminClient
          .from('fleet_units')
          .select(
            'id, listing_id, owner_id, unit_label, registration_number, permit_type, permit_expiry, insurance_expiry, fitness_expiry, verification_status, unit_status, notes'
          )
          .eq('listing_id', listingId)
          .order('created_at', { ascending: true });

        if (!unitsRes?.error && Array.isArray(unitsRes?.data)) {
          fleetUnits = unitsRes.data.map((u: any) => {
            const label = String(u.registration_number || u.unit_label || 'Vehicle Unit');
            unitLabelById.set(String(u.id), label);
            return {
              id: String(u.id),
              listingId: String(u.listing_id),
              ownerId: String(u.owner_id),
              unitLabel: String(u.unit_label || 'Vehicle Unit'),
              registrationNumber: u.registration_number ?? null,
              permitType: u.permit_type ?? 'NOT_APPLICABLE',
              permitExpiry: u.permit_expiry ?? null,
              insuranceExpiry: u.insurance_expiry ?? null,
              fitnessExpiry: u.fitness_expiry ?? null,
              verificationStatus: (u.verification_status || 'PENDING') as FleetUnitItem['verificationStatus'],
              unitStatus: (u.unit_status || 'ACTIVE') as FleetUnitItem['unitStatus'],
              notes: u.notes ?? null,
            };
          });
        }

        const summaryRes = await adminClient.rpc('get_fleet_calendar_summary', {
          p_listing_id: listingId,
        });
        if (!summaryRes?.error && Array.isArray(summaryRes?.data) && summaryRes.data.length > 0) {
          hasDailyCapacity = true;
          for (const row of summaryRes.data) {
            const dayKey = String(row.day);
            dailyCapacity[dayKey] = {
              day: dayKey,
              totalUnits: Number(row.total_units ?? 0),
              bookedUnits: Number(row.booked_units ?? 0),
              pendingUnits: Number(row.pending_units ?? 0),
              manualBlockedUnits: Number(row.manual_blocked_units ?? 0),
              availableUnits: Number(row.available_units ?? 0),
            };
          }
        }
      } catch {
        // Optional fleet tables/RPCs fallback gracefully on pre-migration or legacy mocks
      }
    }

    const totalUnits =
      typeof listingRecord?.fleet_total_units === 'number'
        ? listingRecord.fleet_total_units
        : fleetUnits.filter((u) => u.unitStatus !== 'INACTIVE').length || 1;
    const activeUnits =
      typeof listingRecord?.fleet_active_units === 'number'
        ? listingRecord.fleet_active_units
        : fleetUnits.length > 0
        ? fleetUnits.filter((u) => u.unitStatus === 'ACTIVE' && u.verificationStatus === 'VERIFIED').length
        : 1;
    const fleetSummary: FleetSummary = {
      totalUnits,
      activeUnits,
      isMultiUnit: totalUnits > 1 || activeUnits > 1 || fleetUnits.length > 1,
    };

    // Query pending review bookings to show in amber on availability calendar
    let pendingRanges: BlockedRange[] = [];
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: pendingBookings } = await adminClient
          .from('bookings')
          .select('id, start_date, end_date, booking_status, status')
          .eq('listing_id', listingId)
          .or('status.in.(PENDING,PENDING_OWNER_REVIEW),booking_status.in.(PENDING,PENDING_OWNER_REVIEW)');

        if (pendingBookings && pendingBookings.length > 0) {
          const activePending = pendingBookings.filter((b: any) => !b.end_date || b.end_date >= todayStr);
          pendingRanges = activePending.map((b: any) => ({
            id: `pending-${b.id}`,
            startDate: String(b.start_date),
            endDate: String(b.end_date),
            reason: 'PENDING_REQUEST' as const,
            reasonLabel: 'Pending Review',
          }));
        }
      } catch (pendingErr) {
        console.warn('[getAvailabilityAction] Failed to load pending bookings:', pendingErr);
      }
    }

    // 2. Authoritative query: Try canonical RPC get_active_blocked_intervals first
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: rpcIntervals, error: rpcErr } = await adminClient.rpc('get_active_blocked_intervals', {
          p_listing_id: listingId,
        });

        if (!rpcErr && Array.isArray(rpcIntervals)) {
          // Also fetch units_blocked & fleet_unit_id from blocked_dates so multi-unit badges display accurately
          const blockMeta = new Map<string, { unitsBlocked: number; fleetUnitId?: string | null; unitLabel?: string | null }>();
          try {
            const metaRes = await adminClient
              .from('blocked_dates')
              .select('id, units_blocked, fleet_unit_id')
              .eq('listing_id', listingId)
              .gte('end_date', todayStr);
            if (!metaRes?.error && Array.isArray(metaRes?.data)) {
              for (const m of metaRes.data) {
                const fUid = m.fleet_unit_id ? String(m.fleet_unit_id) : null;
                blockMeta.set(String(m.id), {
                  unitsBlocked: Number(m.units_blocked ?? 1),
                  fleetUnitId: fUid,
                  unitLabel: fUid ? unitLabelById.get(fUid) ?? null : null,
                });
              }
            }
          } catch {
            // Optional metadata enrichment
          }

          // Also fetch active bookings for this listing so owners can inspect & allocate plates inline
          const bookingMeta = new Map<
            string,
            { bookingId: string; fleetUnitId: string | null; assignedPlate: string | null; bookingStatus: string | null }
          >();
          try {
            const bRes = await adminClient
              .from('bookings')
              .select('id, fleet_unit_id, vehicle_registration_number, status, booking_status')
              .eq('listing_id', listingId)
              .gte('end_date', todayStr);
            if (!bRes?.error && Array.isArray(bRes?.data)) {
              for (const b of bRes.data) {
                const fUid = b.fleet_unit_id ? String(b.fleet_unit_id) : null;
                const unitLbl = fUid ? unitLabelById.get(fUid) ?? null : null;
                bookingMeta.set(`booking-${b.id}`, {
                  bookingId: String(b.id),
                  fleetUnitId: fUid,
                  assignedPlate: b.vehicle_registration_number ? String(b.vehicle_registration_number) : unitLbl,
                  bookingStatus: b.booking_status || b.status || null,
                });
              }
            }
          } catch {
            // Optional booking metadata enrichment
          }

          const blockedRanges: BlockedRange[] = rpcIntervals.map((i: any) => {
            const meta = blockMeta.get(String(i.id));
            const bMeta = i.is_booking ? bookingMeta.get(String(i.id)) : undefined;
            return {
              id: String(i.id),
              startDate: String(i.start_date),
              endDate: String(i.end_date),
              reason: i.is_booking ? ('BOOKING' as const) : ('MANUAL' as const),
              reasonLabel: i.reason_label || undefined,
              unitsBlocked: meta?.unitsBlocked,
              fleetUnitId: bMeta?.fleetUnitId ?? meta?.fleetUnitId ?? null,
              unitLabel: meta?.unitLabel ?? null,
              bookingId: bMeta?.bookingId ?? null,
              assignedPlate: bMeta?.assignedPlate ?? null,
              bookingStatus: bMeta?.bookingStatus ?? null,
            };
          });

          const futureBookingDates: string[] = [];
          for (const i of rpcIntervals) {
            if (i.is_booking) {
              if (i.start_date >= todayStr) {
                futureBookingDates.push(i.start_date);
              } else if (i.end_date >= todayStr) {
                futureBookingDates.push(todayStr);
              }
            }
          }
          futureBookingDates.sort();
          const nextBookingDate = futureBookingDates.length > 0 ? futureBookingDates[0] : null;

          return {
            success: true,
            data: {
              blockedRanges: [...blockedRanges, ...pendingRanges],
              nextBookingDate,
              fleetSummary,
              dailyCapacity: hasDailyCapacity ? dailyCapacity : undefined,
              fleetUnits: fleetUnits.length > 0 ? fleetUnits : undefined,
            },
          };
        }
      } catch (rpcEx) {
        console.warn('[getAvailabilityAction] RPC fallback to direct tables:', rpcEx);
      }
    }

    // Fallback: Fetch manual blocked dates and active bookings in parallel
    const [blockedRes, bookingsRes] = await Promise.all([
      supabase
        .from('blocked_dates')
        .select('id, start_date, end_date, reason, booking_id')
        .eq('listing_id', listingId),
      supabase
        .from('bookings')
        .select('id, start_date, end_date, booking_status, status')
        .eq('listing_id', listingId)
        .or(ACTIVE_BOOKING_STATUS_OR_FILTER)
    ]);

    let blocks = blockedRes.data;
    let bookings = bookingsRes.data;

    // Retry with adminClient if user token was blocked by PostgREST RLS
    if (blockedRes.error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminBlocks = await adminClient
          .from('blocked_dates')
          .select('id, start_date, end_date, reason, booking_id')
          .eq('listing_id', listingId);
        blocks = adminBlocks.data;
      } catch {
        // ignore
      }
    }

    if (bookingsRes.error && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminBookings = await adminClient
          .from('bookings')
          .select('id, start_date, end_date, booking_status, status')
          .eq('listing_id', listingId)
          .or(ACTIVE_BOOKING_STATUS_OR_FILTER);
        bookings = adminBookings.data;
      } catch {
        // ignore
      }
    }

    // Canonical active filter: only include intervals intersecting today or the future (end_date >= todayStr)
    const activeBlocks = (blocks || []).filter(b => !b.end_date || b.end_date >= todayStr);
    const activeBookings = (bookings || []).filter(b => !b.end_date || b.end_date >= todayStr);

    const blockedList: BlockedRange[] = activeBlocks.map(b => {
      const isBooking = b.reason === 'BOOKING';
      const range: BlockedRange = {
        id: b.id,
        startDate: b.start_date,
        endDate: b.end_date,
        reason: isBooking ? 'BOOKING' : 'MANUAL',
      };
      if (b.reason && b.reason !== 'MANUAL' && b.reason !== 'BOOKING') {
        range.reasonLabel = b.reason;
      }
      return range;
    });

    const dedupedBookingsList: BlockedRange[] = activeBookings
      .filter(bkg => {
        const isAlreadyBlocked = activeBlocks.some(b => {
          const matchesBookingId = Boolean(
            b.booking_id && (b.booking_id === bkg.id || b.booking_id === `booking-${bkg.id}` || `booking-${b.booking_id}` === bkg.id)
          );
          const matchesBookingDates = b.reason === 'BOOKING' && b.start_date === bkg.start_date && b.end_date === bkg.end_date;
          return matchesBookingId || matchesBookingDates;
        });
        return !isAlreadyBlocked;
      })
      .map(b => ({
        id: `booking-${b.id}`,
        startDate: b.start_date,
        endDate: b.end_date,
        reason: 'BOOKING' as const
      }));

    const blockedRanges: BlockedRange[] = [
      ...blockedList,
      ...dedupedBookingsList,
      ...pendingRanges
    ];

    // Compute nextBookingDate (earliest upcoming confirmed booking date)
    const futureBookingDates: string[] = [];
    for (const b of (bookings || [])) {
      if (b.start_date >= todayStr) {
        futureBookingDates.push(b.start_date);
      } else if (b.end_date >= todayStr) {
        futureBookingDates.push(todayStr);
      }
    }
    for (const b of (blocks || [])) {
      if (b.reason === 'BOOKING') {
        if (b.start_date >= todayStr) {
          futureBookingDates.push(b.start_date);
        } else if (b.end_date >= todayStr) {
          futureBookingDates.push(todayStr);
        }
      }
    }
    futureBookingDates.sort();
    const nextBookingDate = futureBookingDates.length > 0 ? futureBookingDates[0] : null;

    return { 
      success: true, 
      data: { 
        blockedRanges,
        nextBookingDate,
        fleetSummary,
        dailyCapacity: hasDailyCapacity ? dailyCapacity : undefined,
        fleetUnits: fleetUnits.length > 0 ? fleetUnits : undefined,
      } 
    };
  } catch (err: any) {
    console.error('[getAvailabilityAction] unexpected failure:', err);
    return { 
      error: 'AVAILABILITY_LOAD_FAILED', 
      message: 'Unable to load availability schedule. Retry available.' 
    };
  }
}

/**
 * Authoritative Server Action: Block date ranges manually on a listing.
 */
export async function blockDatesAction(
  listingId: string,
  startDate: string,
  endDate: string,
  reason?: string,
  note?: string,
  options?: { unitsBlocked?: number; fleetUnitId?: string | null }
): Promise<AvailabilityActionResponse<any>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    // 1. Authentication (must run before payload/date validation)
    const session = await verifyActiveSession();
    if (!session.ok) {
      return {
        error: session.error,
        message: session.message,
      };
    }

    const supabase = getSupabaseServerClient(session.token);

    // 2. Authorization: Verify caller owns listing
    let isAuthorized = false;
    let listingFound = false;

    const { data: listing } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      if (listing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
        isAuthorized = true;
      }
    } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: adminListing } = await adminClient
          .from('listings')
          .select('owner_id')
          .eq('id', listingId)
          .maybeSingle();
        if (adminListing) {
          listingFound = true;
          if (adminListing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
            isAuthorized = true;
          }
        }
      } catch {
        // ignore
      }
    }

    if (!listingFound) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    if (!isAuthorized) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'You are not authorized to block dates on this listing.' 
      };
    }

    // 3. Date Range & Payload Validation
    if (!startDate || !endDate) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Please select both start and end dates.' 
      };
    }
    if (!isValidCalendarDate(startDate) || !isValidCalendarDate(endDate)) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Invalid date format provided.' 
      };
    }
    const start = new Date(`${startDate}T00:00:00.000Z`);
    const end = new Date(`${endDate}T00:00:00.000Z`);
    if (endDate < startDate) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'End date cannot be earlier than start date.' 
      };
    }
    const todayStr = getTodayIST();
    if (endDate < todayStr) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Cannot block dates entirely in the past.' 
      };
    }
    if (startDate < todayStr) {
      return {
        error: 'INVALID_DATE_RANGE',
        message: 'Start date cannot be in the past.',
      };
    }
    const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    if (diffDays > 365) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Date range cannot exceed 365 days.' 
      };
    }

    const fleetUnitId = options?.fleetUnitId ?? null;
    if (fleetUnitId && !isValidUUID(fleetUnitId)) {
      return {
        error: 'UNIT_NOT_FOUND',
        message: 'Valid physical vehicle unit ID is required.',
      };
    }

    const unitsBlocked =
      options?.unitsBlocked !== undefined ? Number(options.unitsBlocked) : 1;
    if (!Number.isInteger(unitsBlocked) || unitsBlocked < 1) {
      return {
        error: 'INVALID_INPUT',
        message: 'Units to block must be a positive whole number.',
      };
    }
    if (fleetUnitId && unitsBlocked !== 1) {
      return {
        error: 'INVALID_INPUT',
        message: 'Blocking a specific physical vehicle blocks exactly 1 unit.',
      };
    }

    const sanitizedReason = (note?.trim() ? `Custom: ${note.trim()}` : reason || 'MANUAL').slice(0, 50);

    // Try atomic capacity-aware RPC create_manual_block first
    if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        if (typeof adminClient.rpc === 'function') {
          const rpcRes = await adminClient.rpc('create_manual_block', {
            p_listing_id: listingId,
            p_start_date: startDate,
            p_end_date: endDate,
            p_reason: sanitizedReason,
            p_units_blocked: unitsBlocked,
            p_fleet_unit_id: fleetUnitId,
            p_owner_id: session.userId,
          });

          if (!rpcRes?.error && rpcRes?.data && typeof rpcRes.data === 'object') {
            if (rpcRes.data.success) {
              revalidatePath(`/listings/${listingId}`);
              revalidatePath(`/owner/listings/${listingId}/edit`);
              revalidatePath('/owner');
              revalidatePath('/owner/listings');
              return { success: true, data: rpcRes.data.data };
            }
            return {
              error: (rpcRes.data.code || 'AVAILABILITY_UPDATE_FAILED') as AvailabilityErrorCode,
              message: rpcRes.data.message || 'Unable to block selected dates.',
            };
          }

          if (rpcRes?.error && rpcRes.error.code !== 'PGRST202' && rpcRes.error.code !== '42883') {
            console.error('[blockDatesAction] create_manual_block RPC error:', rpcRes.error);
            return {
              error: 'AVAILABILITY_UPDATE_FAILED',
              message: 'Unable to block selected dates. Retry available.',
            };
          }
        }
      } catch (rpcCatchErr) {
        console.warn('[blockDatesAction] create_manual_block fallback:', rpcCatchErr);
      }
    }

    // 4. Overlap Check: Prevent conflicts with active confirmed bookings (fail closed on DB error)
    const { data: conflictingBookings, error: bookingsCheckErr } = await supabase
      .from('bookings')
      .select('id')
      .eq('listing_id', listingId)
      .or(ACTIVE_BOOKING_STATUS_OR_FILTER)
      .lte('start_date', endDate)
      .gte('end_date', startDate)
      .limit(1);

    if (bookingsCheckErr) {
      console.error('[blockDatesAction] bookings conflict check failed:', bookingsCheckErr);
      return {
        error: 'AVAILABILITY_UPDATE_FAILED',
        message: 'Unable to verify existing bookings. Retry available.',
      };
    }

    if (conflictingBookings && conflictingBookings.length > 0) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range conflicts with an existing confirmed booking.' 
      };
    }

    // 5. Pre-insert conflict check: Prevent overlaps with existing blocked periods (fail closed on DB error)
    const { data: conflictingBlocks, error: blockCheckErr } = await supabase
      .from('blocked_dates')
      .select('id')
      .eq('listing_id', listingId)
      .lte('start_date', endDate)
      .gte('end_date', startDate)
      .limit(1);

    if (blockCheckErr) {
      console.error('[blockDatesAction] blocked_dates conflict check failed:', blockCheckErr);
      return {
        error: 'AVAILABILITY_UPDATE_FAILED',
        message: 'Unable to verify blocked periods. Retry available.',
      };
    }

    if (conflictingBlocks && conflictingBlocks.length > 0) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range overlaps with an existing blocked period.' 
      };
    }

    // 6. Safely encode reason & note into reason VARCHAR(50)
    const insertPayload = {
      listing_id: listingId,
      start_date: startDate,
      end_date: endDate,
      reason: sanitizedReason
    };

    let insertedData: any = null;
    let insertError: any = null;

    const res = await supabase
      .from('blocked_dates')
      .insert(insertPayload)
      .select()
      .maybeSingle();

    insertedData = res.data;
    insertError = res.error;

    if (insertError && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      const isExclusionViolation = 
        insertError.code === '23P01' ||
        String(insertError.message || '').includes('23P01') ||
        String(insertError.message || '').includes('exclude_overlapping_dates') ||
        String(insertError.details || '').includes('exclude_overlapping_dates') ||
        String(insertError.hint || '').includes('exclude_overlapping_dates');

      if (isExclusionViolation) {
        return { 
          error: 'INVALID_DATE_RANGE', 
          message: 'Selected date range overlaps with an existing blocked period.' 
        };
      }

      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('blocked_dates')
          .insert(insertPayload)
          .select()
          .maybeSingle();
        insertedData = adminRes.data;
        insertError = adminRes.error;
      } catch (adminErr: any) {
        const isExclusionInAdmin = 
          adminErr?.code === '23P01' ||
          String(adminErr?.message || '').includes('23P01') ||
          String(adminErr?.message || '').includes('exclude_overlapping_dates') ||
          String(adminErr?.details || '').includes('exclude_overlapping_dates');

        if (isExclusionInAdmin) {
          return { 
            error: 'INVALID_DATE_RANGE', 
            message: 'Selected date range overlaps with an existing blocked period.' 
          };
        }
      }
    }

    if (insertError) {
      const isExclusionViolation = 
        insertError.code === '23P01' ||
        String(insertError.message || '').includes('23P01') ||
        String(insertError.message || '').includes('exclude_overlapping_dates') ||
        String(insertError.details || '').includes('exclude_overlapping_dates') ||
        String(insertError.hint || '').includes('exclude_overlapping_dates');

      if (isExclusionViolation) {
        return { 
          error: 'INVALID_DATE_RANGE', 
          message: 'Selected date range overlaps with an existing blocked period.' 
        };
      }

      console.error('[blockDatesAction] insert failed:', insertError);
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Unable to block selected dates. Retry available.' 
      };
    }

    revalidatePath(`/listings/${listingId}`);
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
    revalidatePath('/owner/listings');
    return { success: true, data: insertedData };
  } catch (err: any) {
    const isExclusionViolation = 
      err?.code === '23P01' ||
      String(err?.message || '').includes('23P01') ||
      String(err?.message || '').includes('exclude_overlapping_dates') ||
      String(err?.details || '').includes('exclude_overlapping_dates');

    if (isExclusionViolation) {
      return { 
        error: 'INVALID_DATE_RANGE', 
        message: 'Selected date range overlaps with an existing blocked period.' 
      };
    }

    console.error('[blockDatesAction] unexpected error:', err);
    return { 
      error: 'AVAILABILITY_UPDATE_FAILED', 
      message: 'Unable to block selected dates. Retry available.' 
    };
  }
}

/**
 * Authoritative Server Action: Unblock a manually blocked date range on a listing.
 */
export async function unblockDatesAction(
  listingId: string, 
  blockId: string
): Promise<AvailabilityActionResponse<any>> {
  try {
    if (!listingId || !isValidUUID(listingId)) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }
    if (!blockId) {
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Invalid block identifier provided.' 
      };
    }
    if (blockId.startsWith('booking-') || blockId.startsWith('pending-')) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'Cannot manually unblock dates reserved by an active customer booking.' 
      };
    }

    if (!isValidUUID(blockId)) {
      return {
        error: 'AVAILABILITY_UPDATE_FAILED',
        message: 'Invalid block identifier provided.',
      };
    }

    const session = await verifyActiveSession();
    if (!session.ok) {
      return {
        error: session.error,
        message: session.message,
      };
    }

    const supabase = getSupabaseServerClient(session.token);

    // 1. Authorize: Verify caller owns listing
    let isAuthorized = false;
    let listingFound = false;

    const { data: listing } = await supabase
      .from('listings')
      .select('owner_id')
      .eq('id', listingId)
      .maybeSingle();

    if (listing) {
      listingFound = true;
      if (listing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
        isAuthorized = true;
      }
    } else if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const { data: adminListing } = await adminClient
          .from('listings')
          .select('owner_id')
          .eq('id', listingId)
          .maybeSingle();
        if (adminListing) {
          listingFound = true;
          if (adminListing.owner_id === session.userId || session.role === 'ADMIN' || session.role === 'SUPER_ADMIN') {
            isAuthorized = true;
          }
        }
      } catch {
        // ignore
      }
    }

    if (!listingFound) {
      return { 
        error: 'LISTING_NOT_FOUND', 
        message: 'The requested listing could not be found.' 
      };
    }

    if (!isAuthorized) {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'You are not authorized to unblock dates on this listing.' 
      };
    }

    // 2. Verify the block exists and is not booking-linked
    const { data: block } = await supabase
      .from('blocked_dates')
      .select('id, reason')
      .eq('id', blockId)
      .eq('listing_id', listingId)
      .maybeSingle();

    if (block?.reason === 'BOOKING') {
      return { 
        error: 'PERMISSION_DENIED', 
        message: 'Cannot manually unblock dates reserved by an active customer booking.' 
      };
    }

    // 3. Delete the blocked date record (never delete BOOKING rows)
    let deleteError: any = null;
    const res = await supabase
      .from('blocked_dates')
      .delete()
      .eq('id', blockId)
      .eq('listing_id', listingId)
      .neq('reason', 'BOOKING');

    deleteError = res.error;

    if (deleteError && process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
      try {
        const adminClient = getSupabaseAdminClient();
        const adminRes = await adminClient
          .from('blocked_dates')
          .delete()
          .eq('id', blockId)
          .eq('listing_id', listingId)
          .neq('reason', 'BOOKING');
        deleteError = adminRes.error;
      } catch {
        // ignore
      }
    }

    if (deleteError) {
      console.error('[unblockDatesAction] delete failed:', deleteError);
      return { 
        error: 'AVAILABILITY_UPDATE_FAILED', 
        message: 'Unable to unblock dates. Retry available.' 
      };
    }

    revalidatePath(`/listings/${listingId}`);
    revalidatePath(`/owner/listings/${listingId}/edit`);
    revalidatePath('/owner');
    revalidatePath('/owner/listings');
    return { success: true };
  } catch (err: any) {
    console.error('[unblockDatesAction] unexpected error:', err);
    return { 
      error: 'AVAILABILITY_UPDATE_FAILED', 
      message: 'Unable to unblock dates. Retry available.' 
    };
  }
}

