'use client';

import React, { useState, useMemo } from 'react';
import {
  format,
  differenceInCalendarDays,
  startOfDay,
  parseISO,
  isAfter,
  isBefore,
  isSameDay,
} from 'date-fns';
import {
  AlertTriangle,
  Loader2,
  Calendar,
  X,
  Ban,
  Wrench,
  User,
  HelpCircle,
  Minus,
  Plus,
  Car,
} from 'lucide-react';
import { ActionPanelProps, BlockReason } from './types';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';

const REASONS: Array<{
  id: BlockReason;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'MAINTENANCE',
    label: 'Maintenance & Servicing',
    description: 'Vehicle inspection, oil change, or fitness check',
    icon: Wrench,
  },
  {
    id: 'PERSONAL',
    label: 'Personal Use',
    description: 'Vehicle scheduled for servicing or private tour',
    icon: User,
  },
  {
    id: 'UNAVAILABLE',
    label: 'Temporarily Unavailable',
    description: 'Vehicle parked or temporarily off-market',
    icon: Ban,
  },
  {
    id: 'CUSTOM',
    label: 'Custom / Other',
    description: 'Specify a custom reason with notes',
    icon: HelpCircle,
  },
];

export function ActionPanel({
  selectedRange,
  activeListing,
  blockedRanges,
  isSubmitting,
  onBlockRange,
  onCancel,
  fleetSummary,
  fleetUnits = [],
  minAvailableInSelection,
  onAllocateUnit,
  isOpenMobile = false,
  onCloseMobile,
  className = '',
}: ActionPanelProps) {
  const [selectedReason, setSelectedReason] = useState<BlockReason>('MAINTENANCE');
  const [customNote, setCustomNote] = useState('');
  const [unitsBlocked, setUnitsBlocked] = useState<number>(1);
  const [selectedFleetUnitId, setSelectedFleetUnitId] = useState<string>('');

  const isMultiUnit = Boolean(
    fleetSummary?.isMultiUnit ||
      (fleetSummary?.totalUnits ?? 1) > 1 ||
      (activeListing?.fleetTotalUnits ?? activeListing?.fleet_total_units ?? 1) > 1
  );
  const maxBlockable = Math.max(
    1,
    minAvailableInSelection ?? fleetSummary?.activeUnits ?? activeListing?.fleetActiveUnits ?? 1
  );
  const effectiveUnitsBlocked = selectedFleetUnitId
    ? 1
    : Math.min(Math.max(1, unitsBlocked), maxBlockable);

  // Calculate selected range boundaries and day count
  const { from, to, totalDays } = useMemo(() => {
    if (!selectedRange?.from) {
      return { from: null, to: null, totalDays: 0 };
    }
    const f = startOfDay(selectedRange.from);
    const t = selectedRange.to ? startOfDay(selectedRange.to) : f;
    const days = differenceInCalendarDays(t, f) + 1;
    return { from: f, to: t, totalDays: days };
  }, [selectedRange]);

  // Preemptive conflict detection against confirmed renter bookings
  const overlappingBookings = useMemo(() => {
    if (!from || !to) return [];
    return blockedRanges.filter((b) => {
      if (b.reason !== 'BOOKING') return false;
      try {
        const bStart = startOfDay(parseISO(b.startDate));
        const bEnd = startOfDay(parseISO(b.endDate));
        return (
          (isAfter(to, bStart) || isSameDay(to, bStart)) &&
          (isBefore(from, bEnd) || isSameDay(from, bEnd))
        );
      } catch {
        return false;
      }
    });
  }, [from, to, blockedRanges]);

  const conflictBooking = useMemo(() => {
    if (isMultiUnit) return null;
    return overlappingBookings[0] ?? null;
  }, [isMultiUnit, overlappingBookings]);

  const hasConflict = Boolean(conflictBooking) || (isMultiUnit && minAvailableInSelection !== undefined && minAvailableInSelection <= 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!from || !to || hasConflict || isSubmitting) return;

    const note = selectedReason === 'CUSTOM' ? customNote.trim() : undefined;
    if (isMultiUnit) {
      await onBlockRange(selectedReason, note, {
        unitsBlocked: effectiveUnitsBlocked,
        fleetUnitId: selectedFleetUnitId || null,
      });
    } else {
      await onBlockRange(selectedReason, note);
    }
  };

  if (!from) {
    return null;
  }

  const panelContent = (
    <div className="space-y-4 text-text-primary">
      {/* Selection Summary Header */}
      <div className="p-4 bg-brand-50/50 dark:bg-brand-950/20 border border-brand-100 dark:border-brand-900/50 rounded-2xl space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold uppercase tracking-wider text-brand-primary flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5" />
            Selected Period
          </span>
          <span className="text-xs font-extrabold px-2.5 py-0.5 rounded-full bg-brand-primary text-white">
            {totalDays} {totalDays === 1 ? 'Day' : 'Days'}
          </span>
        </div>

        <div>
          <p className="text-sm sm:text-base font-extrabold text-text-primary">
            {format(from, 'MMM d, yyyy')}
            {to && !isSameDay(from, to) ? ` — ${format(to, 'MMM d, yyyy')}` : ''}
          </p>
          {activeListing && (
            <p className="text-xs text-text-secondary truncate mt-0.5">
              Item: <strong className="text-text-primary font-semibold">{activeListing.title}</strong>
            </p>
          )}
        </div>
      </div>

      {/* Preemptive Conflict Warning Banner */}
      {hasConflict && (
        <div
          role="alert"
          className="p-3.5 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-2xl flex items-start gap-3 text-rose-800 dark:text-rose-200"
        >
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="text-xs font-bold">Booking Conflict Detected</p>
            <p className="text-xs text-rose-700 dark:text-rose-300">
              The selected date range overlaps with an active renter reservation. Confirmed bookings cannot be manually blocked. Please adjust your date selection.
            </p>
          </div>
        </div>
      )}

      {/* Blocking Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {isMultiUnit && (
          <div className="p-3.5 rounded-2xl border border-border-subtle bg-surface-base dark:bg-slate-900/50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-text-primary">Units to Block</p>
                <p className="text-[11px] text-text-muted">
                  {minAvailableInSelection !== undefined
                    ? `${minAvailableInSelection} available across selected dates`
                    : `${fleetSummary?.activeUnits ?? 1} active units in fleet`}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Decrease units"
                  disabled={Boolean(selectedFleetUnitId) || effectiveUnitsBlocked <= 1}
                  onClick={() => setUnitsBlocked((u) => Math.max(1, u - 1))}
                  className="w-8 h-8 rounded-lg border border-border-subtle bg-surface-lowest dark:bg-surface-subtle flex items-center justify-center disabled:opacity-40"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-6 text-center text-sm font-extrabold tabular-nums">
                  {effectiveUnitsBlocked}
                </span>
                <button
                  type="button"
                  aria-label="Increase units"
                  disabled={Boolean(selectedFleetUnitId) || effectiveUnitsBlocked >= maxBlockable}
                  onClick={() => setUnitsBlocked((u) => Math.min(maxBlockable, u + 1))}
                  className="w-8 h-8 rounded-lg border border-border-subtle bg-surface-lowest dark:bg-surface-subtle flex items-center justify-center disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {fleetUnits.length > 0 && (
              <div className="space-y-1">
                <label
                  htmlFor="fleet-unit-select"
                  className="text-[11px] font-semibold text-text-secondary flex items-center gap-1"
                >
                  <Car className="w-3 h-3 text-brand-primary" />
                  Specific Vehicle Plate (Optional)
                </label>
                <select
                  id="fleet-unit-select"
                  value={selectedFleetUnitId}
                  onChange={(e) => {
                    setSelectedFleetUnitId(e.target.value);
                    if (e.target.value) setUnitsBlocked(1);
                  }}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <option value="">Any available fleet unit ({effectiveUnitsBlocked} car{effectiveUnitsBlocked > 1 ? 's' : ''})</option>
                  {fleetUnits
                    .filter((u) => u.unitStatus === 'ACTIVE' && u.verificationStatus === 'VERIFIED')
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.unitLabel}
                        {u.registrationNumber ? ` (${u.registrationNumber})` : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* Active Bookings on Selected Dates (Multi-Unit Inspection & Inline Plate Allocation) */}
        {isMultiUnit && overlappingBookings.length > 0 && (
          <div className="p-3.5 rounded-2xl border border-border-subtle bg-surface-base dark:bg-slate-900/40 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
                Bookings on Selected Dates ({overlappingBookings.length})
              </span>
            </div>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {overlappingBookings.map((b, idx) => {
                const bId = b.bookingId || (b.id?.startsWith('booking-') ? b.id.replace('booking-', '') : null);
                return (
                  <div
                    key={b.id || `${b.startDate}-${b.endDate}-${idx}`}
                    className="p-2.5 rounded-xl bg-surface-lowest dark:bg-surface-subtle border border-border-subtle/80 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-text-primary">
                        {b.startDate} → {b.endDate}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          b.assignedPlate
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                        }`}
                      >
                        {b.assignedPlate || 'Unassigned'}
                      </span>
                    </div>
                    {onAllocateUnit && bId && fleetUnits.length > 0 && (
                      <select
                        aria-label={`Assign vehicle plate for booking ${b.startDate} to ${b.endDate}`}
                        value={b.fleetUnitId || ''}
                        onChange={(e) => {
                          if (e.target.value) {
                            void onAllocateUnit(bId, e.target.value);
                          }
                        }}
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-border-subtle bg-surface-lowest dark:bg-surface-subtle text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                      >
                        <option value="">Assign vehicle plate...</option>
                        {fleetUnits
                          .filter((u) => u.unitStatus === 'ACTIVE' && u.verificationStatus === 'VERIFIED')
                          .map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.unitLabel}
                              {u.registrationNumber ? ` (${u.registrationNumber})` : ''}
                            </option>
                          ))}
                      </select>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <label className="text-xs font-bold uppercase tracking-wider text-text-muted block">
            Reason for Blocking
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {REASONS.map((r) => {
              const Icon = r.icon;
              const isSelected = selectedReason === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setSelectedReason(r.id)}
                  className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                    isSelected
                      ? 'border-brand-primary bg-brand-50/60 dark:bg-brand-950/30 text-text-primary ring-1 ring-brand-primary/30'
                      : 'border-border-subtle bg-surface-lowest dark:bg-surface-subtle text-text-secondary hover:border-brand-200'
                  }`}
                  aria-pressed={isSelected}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      isSelected ? 'text-brand-primary' : 'text-text-muted'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-text-primary leading-snug">
                      {r.label}
                    </p>
                    <p className="text-xs text-text-muted leading-tight mt-0.5 truncate">
                      {r.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Note Textarea */}
        {selectedReason === 'CUSTOM' && (
          <div className="space-y-1.5">
            <label
              htmlFor="custom-block-note"
              className="text-xs font-semibold text-text-secondary flex items-center justify-between"
            >
              <span>Custom Note / Explanation</span>
              <span className="text-xs text-text-muted">{customNote.length}/200</span>
            </label>
            <textarea
              id="custom-block-note"
              rows={2}
              maxLength={200}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="E.g., Deep cleaning, sensor calibration, or owner travel"
              className="w-full px-3 py-2 text-xs text-text-primary bg-surface-lowest dark:bg-surface-subtle border border-border-subtle rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 resize-none"
            />
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-2">
          <button
            type="submit"
            disabled={hasConflict || isSubmitting}
            className="flex-1 min-h-[44px] px-4 py-2.5 bg-brand-primary hover:bg-brand-hover text-white text-xs font-bold rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label={`Block ${totalDays} selected dates`}
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Blocking Dates...</span>
              </>
            ) : (
              <span>Block {totalDays} {totalDays === 1 ? 'Date' : 'Dates'}</span>
            )}
          </button>

          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="min-h-[44px] px-4 py-2.5 border border-border-subtle bg-surface-lowest dark:bg-surface-subtle hover:bg-surface-subtle text-text-secondary hover:text-text-primary text-xs font-bold rounded-xl transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label="Cancel date selection"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <>
      {/* Desktop & Tablet In-Page Panel */}
      <div
        className={`hidden md:block bg-surface-lowest dark:bg-surface-subtle rounded-2xl border border-border-subtle p-5 shadow-sm ${className}`}
      >
        <div className="flex items-center justify-between pb-3 mb-3 border-b border-border-subtle">
          <h3 className="text-sm font-bold text-text-primary">
            Block Availability
          </h3>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-text-muted hover:text-text-primary p-2 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            aria-label="Close action panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {panelContent}
      </div>

      {/* Mobile Draggable Bottom Sheet (≤767px) */}
      <div className="md:hidden">
        <Sheet
          open={isOpenMobile && Boolean(from)}
          onOpenChange={(open) => {
            if (!open && onCloseMobile) {
              onCloseMobile();
            }
          }}
        >
          <SheetContent
            side="bottom"
            className="rounded-t-3xl border-t bg-surface-lowest dark:bg-surface-base p-5 max-h-[85dvh] overflow-y-auto space-y-4"
          >
            <SheetHeader className="text-left pb-2 border-b border-border-subtle">
              <SheetTitle className="text-sm font-extrabold text-text-primary">
                Block Availability
              </SheetTitle>
            </SheetHeader>
            {panelContent}
          </SheetContent>
        </Sheet>
      </div>
    </>
  );
}
