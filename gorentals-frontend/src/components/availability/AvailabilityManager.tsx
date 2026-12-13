'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from 'react-hot-toast';
import { Loader2, AlertCircle, RefreshCw } from 'lucide-react';
import { getAvailability, blockDates, unblockDates, allocateBookingUnit } from '@/services/availability';
import { Button } from '@/components/ui/Button';
import { format, addDays, startOfDay, isBefore, isSameDay } from 'date-fns';
import { supabase } from '@/lib/supabase';

import {
  AvailabilityManagerProps,
  BlockedRange,
  BlockRangeOptions,
  DateRange,
  DayCapacityInfo,
  FleetSummary,
  FleetUnitItem,
  SyncStatus,
  BlockReason,
  ListingSummary,
} from './types';
import { AvailabilityHeader } from './AvailabilityHeader';
import { InventorySwitcher } from './InventorySwitcher';
import { CalendarGrid } from './CalendarGrid';
import { ActionPanel } from './ActionPanel';
import { BlockedPeriodsList } from './BlockedPeriodsList';
import { FleetUnitsDrawer } from './FleetUnitsDrawer';

export function AvailabilityManager({
  initialListingId,
  listings = [],
  onListingChange,
  className = '',
}: AvailabilityManagerProps) {
  // Effective listings with self-healing fetch fallback
  const [internalListings, setInternalListings] = useState<ListingSummary[]>(listings);
  const effectiveListings = listings.length > 0 ? listings : internalListings;

  // Current active listing
  const [selectedListingId, setSelectedListingId] = useState<string>(
    () => initialListingId || (effectiveListings.length > 0 ? effectiveListings[0].id : '')
  );

  // Track the initialListingId prop across renders to detect when parent genuinely updates it
  const prevInitialListingIdRef = useRef<string | undefined>(initialListingId);

  // Sync internalListings when external listings prop changes
  useEffect(() => {
    if (listings.length > 0) {
      setInternalListings(listings);
    }
  }, [listings]);

  // Sync selected listing ONLY when parent intentionally updates initialListingId
  useEffect(() => {
    if (initialListingId && initialListingId !== prevInitialListingIdRef.current) {
      prevInitialListingIdRef.current = initialListingId;
      setSelectedListingId(initialListingId);
    }
  }, [initialListingId]);

  // Fallback: if no listing is selected yet, default to first available
  useEffect(() => {
    if (!selectedListingId && effectiveListings.length > 0) {
      setSelectedListingId(effectiveListings[0].id);
    }
  }, [selectedListingId, effectiveListings]);

  // Auto-fetch listings fallback if no listings were provided
  useEffect(() => {
    if (listings.length === 0 && internalListings.length === 0) {
      fetch('/api/owner/metrics')
        .then((res) => res.json())
        .then((json) => {
          const merged = [...(json.listings || []), ...(json.drafts || [])];
          if (json.success && merged.length > 0) {
            setInternalListings(merged);
            setSelectedListingId((prev) => prev || merged[0].id);
          }
        })
        .catch(() => {
          // Graceful fallback
        });
    }
  }, [listings.length, internalListings.length]);

  // User-driven selection change handler
  const handleSelectListing = useCallback(
    (listingId: string) => {
      if (listingId === selectedListingId) return;
      setSelectedListingId(listingId);
      onListingChange?.(listingId);
    },
    [selectedListingId, onListingChange]
  );

  // Operational state
  const [blockedRanges, setBlockedRanges] = useState<BlockedRange[]>([]);
  const [fleetSummary, setFleetSummary] = useState<FleetSummary | undefined>(undefined);
  const [dailyCapacity, setDailyCapacity] = useState<Record<string, DayCapacityInfo> | undefined>(undefined);
  const [fleetUnits, setFleetUnits] = useState<FleetUnitItem[]>([]);
  const [isFleetDrawerOpen, setIsFleetDrawerOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);

  // Calendar interaction state
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>(undefined);
  const [currentMonth, setCurrentMonth] = useState<Date>(() => new Date());
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const [isMobileActionOpen, setIsMobileActionOpen] = useState<boolean>(false);

  // Current active listing object
  const activeListing = useMemo(() => {
    return effectiveListings.find((l) => l.id === selectedListingId) || null;
  }, [effectiveListings, selectedListingId]);

  // Active in-flight listing ID ref to eliminate race conditions
  const activeRequestListingIdRef = useRef<string>(selectedListingId);

  // Fetch availability data for the selected listing
  const loadAvailability = useCallback(async (listingId: string, options?: { silent?: boolean }) => {
    if (!listingId) {
      setLoading(false);
      return;
    }

    activeRequestListingIdRef.current = listingId;

    try {
      if (!options?.silent) {
        setLoading(true);
      }
      setError(null);
      setErrorCode(null);
      setSyncStatus('syncing');

      const data = await getAvailability(listingId);

      // Discard response if user has already switched to another listing
      if (activeRequestListingIdRef.current !== listingId) {
        return;
      }

      setBlockedRanges(data.blockedRanges || []);
      setFleetSummary(data.fleetSummary);
      setDailyCapacity(data.dailyCapacity);
      setFleetUnits(data.fleetUnits || []);
      setSyncStatus('synced');
      setLastSyncedAt(new Date());
    } catch (err: any) {
      if (activeRequestListingIdRef.current !== listingId) {
        return;
      }

      console.error('[AvailabilityManager] Failed to load schedule:', err);
      const code = err?.code || 'AVAILABILITY_LOAD_FAILED';
      const msg = err?.message || 'Unable to load availability schedule. Retry available.';
      setErrorCode(code);
      setError(msg);
      setSyncStatus('error');
    } finally {
      if (activeRequestListingIdRef.current === listingId) {
        setLoading(false);
      }
    }
  }, []);

  // Trigger load when active listing changes
  useEffect(() => {
    if (selectedListingId) {
      setSelectedRange(undefined);
      setIsMobileActionOpen(false);
      setBlockedRanges([]);
      loadAvailability(selectedListingId);
    } else {
      setLoading(false);
    }
  }, [selectedListingId, loadAvailability]);

  // Realtime subscription & visibility-aware 30s polling fallback for live availability updates
  useEffect(() => {
    if (!selectedListingId) return;

    let channel: any = null;

    try {
      const channelName = `availability-${selectedListingId}-${Date.now()}`;
      channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'blocked_dates',
            filter: `listing_id=eq.${selectedListingId}`,
          },
          () => {
            loadAvailability(selectedListingId, { silent: true });
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'bookings',
            filter: `listing_id=eq.${selectedListingId}`,
          },
          () => {
            loadAvailability(selectedListingId, { silent: true });
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'fleet_units',
            filter: `listing_id=eq.${selectedListingId}`,
          },
          () => {
            loadAvailability(selectedListingId, { silent: true });
          }
        )
        .subscribe();
    } catch (realtimeErr) {
      console.warn('[AvailabilityManager] Realtime channel subscription failed:', realtimeErr);
    }

    // Polling fallback every 30s only while tab is visible
    const pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadAvailability(selectedListingId, { silent: true });
    }, 30000);

    return () => {
      clearInterval(pollInterval);
      if (channel && typeof supabase.removeChannel === 'function') {
        supabase.removeChannel(channel);
      }
    };
  }, [selectedListingId, loadAvailability]);

  // Handle date range selection changes
  const handleRangeSelect = useCallback((range: DateRange | undefined) => {
    setSelectedRange(range);
    if (range?.from && typeof window !== 'undefined' && window.innerWidth < 768) {
      setIsMobileActionOpen(true);
    } else {
      setIsMobileActionOpen(false);
    }
  }, []);

  const minAvailableInSelection = useMemo(() => {
    if (!selectedRange?.from || !dailyCapacity) return undefined;
    let cur = startOfDay(selectedRange.from);
    const end = startOfDay(selectedRange.to || selectedRange.from);
    let minAvail = fleetSummary?.activeUnits ?? Number.POSITIVE_INFINITY;
    let safetyCounter = 0;
    while ((isBefore(cur, end) || isSameDay(cur, end)) && safetyCounter < 370) {
      const cap = dailyCapacity[format(cur, 'yyyy-MM-dd')];
      if (cap) {
        minAvail = Math.min(minAvail, cap.availableUnits);
      }
      cur = addDays(cur, 1);
      safetyCounter += 1;
    }
    return Number.isFinite(minAvail) ? minAvail : undefined;
  }, [selectedRange, dailyCapacity, fleetSummary?.activeUnits]);

  // Optimistic Block Dates Handler
  const handleBlockRange = async (
    reason: BlockReason,
    note?: string,
    options?: BlockRangeOptions
  ) => {
    if (!selectedListingId || !selectedRange?.from) return;

    const fromDate = selectedRange.from;
    const toDate = selectedRange.to || selectedRange.from;

    const startStr = format(fromDate, 'yyyy-MM-dd');
    const endStr = format(toDate, 'yyyy-MM-dd');

    const matchedUnit = options?.fleetUnitId
      ? fleetUnits.find((u) => u.id === options.fleetUnitId)
      : undefined;

    const tempId = `temp-block-${Date.now()}`;
    const optimisticBlock: BlockedRange = {
      id: tempId,
      startDate: startStr,
      endDate: endStr,
      reason: 'MANUAL',
      reasonLabel: note ? `Custom: ${note}` : reason,
      unitsBlocked: options?.unitsBlocked ?? 1,
      fleetUnitId: options?.fleetUnitId ?? null,
      unitLabel: matchedUnit ? matchedUnit.registrationNumber || matchedUnit.unitLabel : null,
    };

    // Save previous state for rollback
    const previousBlockedRanges = [...blockedRanges];

    // Optimistic UI update
    setBlockedRanges((prev) => [...prev, optimisticBlock]);
    setSyncStatus('syncing');
    setIsSubmitting(true);

    try {
      if (options) {
        await blockDates(selectedListingId, startStr, endStr, reason, note, options);
      } else {
        await blockDates(selectedListingId, startStr, endStr, reason, note);
      }
      toast.success('Dates blocked successfully');
      setSelectedRange(undefined);
      setIsMobileActionOpen(false);
      setSyncStatus('synced');
      setLastSyncedAt(new Date());
      // Re-fetch to ensure exact server IDs and state alignment
      await loadAvailability(selectedListingId);
    } catch (err: any) {
      // Rollback to prior state
      setBlockedRanges(previousBlockedRanges);
      setSyncStatus('error');
      const message = err?.message || 'Unable to block selected dates. Rolling back.';
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Optimistic Unblock Dates Handler
  const handleUnblock = async (blockId: string) => {
    if (!selectedListingId || !blockId) return;

    // Reject unblocking booking reservations defensively
    if (blockId.startsWith('booking-')) {
      toast.error('Active confirmed bookings cannot be manually unblocked.');
      return;
    }

    // Save previous state for rollback
    const previousBlockedRanges = [...blockedRanges];

    // Optimistic removal
    setBlockedRanges((prev) => prev.filter((b) => b.id !== blockId));
    setSyncStatus('syncing');
    setUnblockingId(blockId);

    try {
      await unblockDates(selectedListingId, blockId);
      toast.success('Dates unblocked successfully');
      setSyncStatus('synced');
      setLastSyncedAt(new Date());
      await loadAvailability(selectedListingId);
    } catch (err: any) {
      // Rollback
      setBlockedRanges(previousBlockedRanges);
      setSyncStatus('error');
      toast.error(err?.message || 'Unable to unblock dates. Rolling back.');
    } finally {
      setUnblockingId(null);
    }
  };

  const handleAllocateUnit = async (bookingId: string, fleetUnitId: string) => {
    if (!selectedListingId || !bookingId || !fleetUnitId) return;
    setSyncStatus('syncing');
    try {
      await allocateBookingUnit(bookingId, fleetUnitId);
      toast.success('Vehicle plate assigned to booking');
      setSyncStatus('synced');
      setLastSyncedAt(new Date());
      await loadAvailability(selectedListingId, { silent: true });
    } catch (err: any) {
      setSyncStatus('error');
      toast.error(err?.message || 'Unable to assign vehicle plate.');
    }
  };

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Operations Header */}
      <AvailabilityHeader
        listingTitle={activeListing?.title}
        syncStatus={syncStatus}
        lastSyncedAt={lastSyncedAt}
        fleetSummary={fleetSummary}
        onOpenManageFleet={selectedListingId ? () => setIsFleetDrawerOpen(true) : undefined}
        onRetry={() => selectedListingId && loadAvailability(selectedListingId)}
      />

      {/* Inventory Switcher: Always displayed so owner has complete visual inventory context */}
      <InventorySwitcher
        listings={effectiveListings}
        selectedListingId={selectedListingId}
        onSelectListing={handleSelectListing}
      />

      {/* Loading state for calendar & operations while preserving switcher */}
      {selectedListingId && loading && blockedRanges.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-12 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle gap-3 text-text-muted">
          <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
          <span className="text-xs font-semibold">Loading availability command center...</span>
        </div>
      ) : selectedListingId && error && blockedRanges.length === 0 ? (
        /* Error state for calendar while preserving switcher so owner can switch vehicle */
        <div className="p-8 bg-status-danger-bg rounded-3xl border border-status-error-border/20 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-status-danger-text mx-auto" />
          <div className="space-y-1">
            <p className="text-sm font-bold text-text-primary">
              {errorCode === 'SESSION_EXPIRED'
                ? 'Session Expired'
                : errorCode === 'PERMISSION_DENIED'
                ? 'Permission Denied'
                : errorCode === 'LISTING_NOT_FOUND'
                ? 'Listing Not Found'
                : 'Availability Synchronization Failed'}
            </p>
            <p className="text-xs text-text-secondary max-w-md mx-auto">{error}</p>
          </div>
          <div className="flex items-center justify-center gap-3">
            {errorCode === 'SESSION_EXPIRED' ? (
              <Button asChild variant="primary" size="sm" className="gap-1.5 min-h-[44px]">
                <a href="/login?from=/owner">Sign In Again</a>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loadAvailability(selectedListingId)}
                className="gap-1.5 min-h-[44px]"
              >
                <RefreshCw className="w-4 h-4" /> Retry
              </Button>
            )}
          </div>
        </div>
      ) : selectedListingId ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column (Desktop 60% / 7 cols): Interactive Calendar Grid */}
          <div className="lg:col-span-7 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/70 p-4 sm:p-6 shadow-xs">
            <CalendarGrid
              selectedRange={selectedRange}
              onRangeSelect={handleRangeSelect}
              blockedRanges={blockedRanges}
              dailyCapacity={dailyCapacity}
              fleetTotalUnits={fleetSummary?.totalUnits ?? 1}
              currentMonth={currentMonth}
              onMonthChange={setCurrentMonth}
            />
          </div>

          {/* Right Column (Desktop 40% / 5 cols): Contextual Action Panel & Blocked Periods */}
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-24">
            {/* Desktop / Tablet Idle Selection Helper */}
            {!selectedRange?.from && (
              <div className="hidden md:block bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/70 p-5 shadow-xs">
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-border-subtle">
                  <h3 className="text-sm font-bold text-text-primary">Block Dates</h3>
                  <span className="text-xs text-text-muted">No selection</span>
                </div>
                <div className="p-5 bg-surface-base dark:bg-slate-900/40 rounded-2xl border border-dashed border-border-subtle text-center space-y-2">
                  <p className="text-xs italic text-text-muted">
                    Select a date range on the calendar to block dates.
                  </p>
                </div>
              </div>
            )}

            {/* Desktop / Tablet Contextual Action Panel */}
            <ActionPanel
              selectedRange={selectedRange}
              activeListing={activeListing}
              blockedRanges={blockedRanges}
              isSubmitting={isSubmitting}
              onBlockRange={handleBlockRange}
              onCancel={() => setSelectedRange(undefined)}
              fleetSummary={fleetSummary}
              fleetUnits={fleetUnits}
              minAvailableInSelection={minAvailableInSelection}
              onAllocateUnit={handleAllocateUnit}
              isOpenMobile={isMobileActionOpen}
              onCloseMobile={() => setIsMobileActionOpen(false)}
            />

            {/* Blocked Periods Management List */}
            <div className="bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-border-subtle/70 p-4 sm:p-6 shadow-xs">
              <BlockedPeriodsList
                blockedRanges={blockedRanges}
                onUnblock={handleUnblock}
                unblockingId={unblockingId}
              />
            </div>
          </div>
        </div>
      ) : effectiveListings.length > 0 ? (
        /* Prompt to pick a listing if listings exist but none selected */
        <div className="p-8 bg-surface-lowest dark:bg-surface-subtle rounded-3xl border border-dashed border-border-subtle text-center space-y-3">
          <p className="text-xs font-bold text-text-secondary">
            No item selected. Choose a vehicle above to view its availability calendar.
          </p>
        </div>
      ) : null}

      {selectedListingId && (
        <FleetUnitsDrawer
          open={isFleetDrawerOpen}
          onOpenChange={setIsFleetDrawerOpen}
          listingId={selectedListingId}
          listingTitle={activeListing?.title}
          units={fleetUnits}
          fleetSummary={fleetSummary}
          onUpdated={() => loadAvailability(selectedListingId, { silent: true })}
        />
      )}
    </div>
  );
}
