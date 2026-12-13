'use client';

import React, { useState } from 'react';
import {
  Car,
  Plus,
  Wrench,
  CheckCircle2,
  Trash2,
  Loader2,
  ShieldAlert,
  Clock,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import {
  addFleetUnit,
  updateFleetUnitStatus,
  removeFleetUnit,
} from '@/services/availability';
import type { FleetSummary, FleetUnitItem } from './types';

interface FleetUnitsDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  listingId: string;
  listingTitle?: string;
  units: FleetUnitItem[];
  fleetSummary?: FleetSummary;
  onUpdated: () => Promise<void> | void;
}

export function FleetUnitsDrawer({
  open,
  onOpenChange,
  listingId,
  listingTitle,
  units,
  fleetSummary,
  onUpdated,
}: FleetUnitsDrawerProps) {
  const [unitLabel, setUnitLabel] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [permitType, setPermitType] = useState('NOT_APPLICABLE');
  const [submitting, setSubmitting] = useState(false);
  const [busyUnitId, setBusyUnitId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setFormError(null);
    if (!unitLabel.trim()) {
      setFormError('Please enter a label (e.g. Swift Dzire #2).');
      return;
    }

    setSubmitting(true);
    try {
      await addFleetUnit(listingId, {
        unitLabel: unitLabel.trim(),
        registrationNumber: registrationNumber.trim() || null,
        permitType,
      });
      toast.success('Vehicle unit added to fleet (queued for RTO verification)');
      setUnitLabel('');
      setRegistrationNumber('');
      setPermitType('NOT_APPLICABLE');
      await onUpdated();
    } catch (err: any) {
      const msg = err?.message || 'Unable to add vehicle unit.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMaintenance = async (unit: FleetUnitItem) => {
    const nextStatus = unit.unitStatus === 'ACTIVE' ? 'MAINTENANCE' : 'ACTIVE';
    setBusyUnitId(unit.id);
    try {
      await updateFleetUnitStatus(listingId, unit.id, nextStatus);
      toast.success(
        nextStatus === 'MAINTENANCE'
          ? `${unit.unitLabel} moved to Maintenance`
          : `${unit.unitLabel} marked Active`
      );
      await onUpdated();
    } catch (err: any) {
      toast.error(err?.message || 'Unable to update vehicle status.');
    } finally {
      setBusyUnitId(null);
    }
  };

  const handleRemoveUnit = async (unit: FleetUnitItem) => {
    setBusyUnitId(unit.id);
    try {
      await removeFleetUnit(listingId, unit.id);
      toast.success(`${unit.unitLabel} removed from fleet`);
      await onUpdated();
    } catch (err: any) {
      toast.error(err?.message || 'Unable to remove vehicle unit.');
    } finally {
      setBusyUnitId(null);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-lg overflow-y-auto bg-surface-lowest dark:bg-surface-base p-5 space-y-5"
      >
        <SheetHeader className="text-left pb-3 border-b border-border-subtle">
          <SheetTitle className="text-base font-extrabold text-text-primary flex items-center gap-2">
            <Car className="w-4 h-4 text-brand-primary" />
            Manage Fleet Vehicles
          </SheetTitle>
          <SheetDescription className="text-xs text-text-secondary">
            {listingTitle ? `${listingTitle} · ` : ''}
            {fleetSummary?.activeUnits ?? 0} verified active of {fleetSummary?.totalUnits ?? units.length} total vehicles
          </SheetDescription>
        </SheetHeader>

        {/* Add Vehicle Unit Form */}
        <form
          onSubmit={handleAddUnit}
          className="p-4 rounded-2xl border border-border-subtle bg-surface-base dark:bg-slate-900/50 space-y-3"
        >
          <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-brand-primary" />
            Add Physical Vehicle to Fleet
          </h4>

          {formError && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="fleet-unit-label" className="text-xs font-semibold text-text-secondary">
                Unit Label *
              </label>
              <input
                id="fleet-unit-label"
                type="text"
                maxLength={80}
                value={unitLabel}
                onChange={(e) => setUnitLabel(e.target.value)}
                placeholder="e.g. Swift Dzire #2"
                className="w-full px-3 py-2 text-xs rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="fleet-unit-plate" className="text-xs font-semibold text-text-secondary">
                Registration Plate
              </label>
              <input
                id="fleet-unit-plate"
                type="text"
                maxLength={24}
                value={registrationNumber}
                onChange={(e) => setRegistrationNumber(e.target.value.toUpperCase())}
                placeholder="e.g. TS07UA1002"
                className="w-full px-3 py-2 text-xs uppercase rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle text-text-primary placeholder:normal-case focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="fleet-unit-permit" className="text-xs font-semibold text-text-secondary">
              Permit Type
            </label>
            <select
              id="fleet-unit-permit"
              value={permitType}
              onChange={(e) => setPermitType(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <option value="NOT_APPLICABLE">Private / Not Applicable</option>
              <option value="COMMERCIAL_YELLOW_PLATE">Commercial Yellow Plate</option>
              <option value="STATE_PERMIT">State Permit</option>
              <option value="ALL_INDIA_PERMIT">All-India Tourist Permit</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] px-4 py-2 bg-brand-primary hover:bg-brand-hover text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Adding Vehicle...</span>
              </>
            ) : (
              <>
                <Plus className="w-4 h-4" />
                <span>Add Vehicle Unit</span>
              </>
            )}
          </button>
        </form>

        {/* Units Roster */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted">
            Registered Fleet Units ({units.length})
          </h4>

          {units.length === 0 ? (
            <p className="text-xs text-text-muted italic py-4 text-center border border-dashed border-border-subtle rounded-xl">
              No fleet units found for this listing yet.
            </p>
          ) : (
            <div className="space-y-2">
              {units.map((unit) => {
                const isBusy = busyUnitId === unit.id;
                const isVerified = unit.verificationStatus === 'VERIFIED';
                const isActive = unit.unitStatus === 'ACTIVE';

                return (
                  <div
                    key={unit.id}
                    className="p-3.5 rounded-2xl border border-border-subtle bg-surface-lowest dark:bg-surface-subtle flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-extrabold text-text-primary truncate">
                          {unit.unitLabel}
                        </span>
                        {unit.registrationNumber && (
                          <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-text-secondary">
                            {unit.registrationNumber}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isVerified
                              ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                              : unit.verificationStatus === 'REJECTED'
                              ? 'bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {isVerified ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {unit.verificationStatus}
                        </span>

                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            isActive
                              ? 'bg-sky-100 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {unit.unitStatus}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleMaintenance(unit)}
                        disabled={isBusy}
                        className="min-h-[44px] px-2.5 py-1.5 rounded-xl border border-border-subtle text-xs font-bold text-text-secondary hover:text-text-primary hover:border-brand-primary flex items-center gap-1 disabled:opacity-50"
                        title={isActive ? 'Move to Maintenance' : 'Restore to Active'}
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Wrench className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {isActive ? 'Maint.' : 'Activate'}
                        </span>
                      </button>

                      {units.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemoveUnit(unit)}
                          disabled={isBusy}
                          aria-label={`Remove ${unit.unitLabel}`}
                          className="min-h-[44px] min-w-[44px] p-1.5 rounded-xl text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center justify-center disabled:opacity-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
