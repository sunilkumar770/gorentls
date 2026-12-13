'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Car, UserCheck, Shield, Info, CheckCircle2 } from 'lucide-react';

export type CarOptionMode = 'SELF_DRIVE_ONLY' | 'WITH_DRIVER_ONLY' | 'BOTH';

export interface DrivingOptionData {
  offersSelfDrive: boolean;
  offersWithDriver: boolean;
  selfDrivePricePerDay: number;
  withDriverPricePerDay: number;
  driverNotes?: string;
  computedPricePerDay: number;
}

interface DrivingOptionsSectionProps {
  initialData?: {
    offersSelfDrive?: boolean;
    offersWithDriver?: boolean;
    selfDrivePricePerDay?: number | null;
    withDriverPricePerDay?: number | null;
    driverNotes?: string | null;
    pricePerDay?: number | null;
  };
  onChange: (data: DrivingOptionData) => void;
  error?: string | null;
}

export function DrivingOptionsSection({
  initialData,
  onChange,
  error,
}: DrivingOptionsSectionProps) {
  // Determine initial mode
  const determineInitialMode = (): CarOptionMode => {
    const sd = initialData?.offersSelfDrive ?? true;
    const wd = initialData?.offersWithDriver ?? false;
    if (sd && wd) return 'BOTH';
    if (wd && !sd) return 'WITH_DRIVER_ONLY';
    return 'SELF_DRIVE_ONLY';
  };

  const [mode, setMode] = useState<CarOptionMode>(determineInitialMode());
  const [selfDrivePrice, setSelfDrivePrice] = useState<string>(
    initialData?.selfDrivePricePerDay
      ? String(initialData.selfDrivePricePerDay)
      : initialData?.pricePerDay
      ? String(initialData.pricePerDay)
      : ''
  );
  const [withDriverPrice, setWithDriverPrice] = useState<string>(
    initialData?.withDriverPricePerDay ? String(initialData.withDriverPricePerDay) : ''
  );
  const [driverNotes, setDriverNotes] = useState<string>(
    initialData?.driverNotes || ''
  );
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Sync state upward whenever values change
  useEffect(() => {
    const offersSelfDrive = mode === 'SELF_DRIVE_ONLY' || mode === 'BOTH';
    const offersWithDriver = mode === 'WITH_DRIVER_ONLY' || mode === 'BOTH';
    const sdNum = offersSelfDrive ? Number(selfDrivePrice) || 0 : 0;
    const wdNum = offersWithDriver ? Number(withDriverPrice) || 0 : 0;

    let computedPrice = 0;
    if (offersSelfDrive && offersWithDriver) {
      if (sdNum > 0 && wdNum > 0) computedPrice = Math.min(sdNum, wdNum);
      else computedPrice = sdNum > 0 ? sdNum : wdNum;
    } else if (offersSelfDrive) {
      computedPrice = sdNum;
    } else if (offersWithDriver) {
      computedPrice = wdNum;
    }

    onChangeRef.current({
      offersSelfDrive,
      offersWithDriver,
      selfDrivePricePerDay: sdNum,
      withDriverPricePerDay: wdNum,
      driverNotes: driverNotes.trim() ? driverNotes.trim() : undefined,
      computedPricePerDay: computedPrice,
    });
  }, [mode, selfDrivePrice, withDriverPrice, driverNotes]);

  const MODES: CarOptionMode[] = ['SELF_DRIVE_ONLY', 'WITH_DRIVER_ONLY', 'BOTH'];
  const handleModeKeyDown = (e: React.KeyboardEvent, currentMode: CarOptionMode) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      setMode(currentMode);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = (MODES.indexOf(currentMode) + 1) % MODES.length;
      setMode(MODES[nextIdx]);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = (MODES.indexOf(currentMode) - 1 + MODES.length) % MODES.length;
      setMode(MODES[prevIdx]);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <label className="block text-sm font-bold text-text-primary mb-1">
          Driving Option *
        </label>
        <p className="text-xs text-text-secondary mb-3">
          Choose how renters can book this car. Single listing with one shared availability calendar.
        </p>

        {/* 3-way Mode Selection Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="radiogroup" aria-label="Car Driving Option">
          {/* 1. Self Drive Only */}
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'SELF_DRIVE_ONLY'}
            tabIndex={mode === 'SELF_DRIVE_ONLY' ? 0 : -1}
            onClick={() => setMode('SELF_DRIVE_ONLY')}
            onKeyDown={(e) => handleModeKeyDown(e, 'SELF_DRIVE_ONLY')}
            className={`p-4 rounded-2xl border text-left transition-all relative flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary cursor-pointer ${
              mode === 'SELF_DRIVE_ONLY'
                ? 'border-brand-primary bg-brand-50/70 dark:bg-brand-950/40 shadow-sm ring-2 ring-brand-primary'
                : 'border-border-subtle bg-surface-lowest hover:border-border-strong hover:bg-surface-subtle'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Car className="w-5 h-5" />
                </div>
                <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                  mode === 'SELF_DRIVE_ONLY'
                    ? 'border-brand-primary bg-brand-primary text-white'
                    : 'border-border-subtle bg-surface-lowest'
                }`}>
                  {mode === 'SELF_DRIVE_ONLY' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </div>
              <h4 className="text-sm font-bold text-text-primary">Self Drive Only</h4>
              <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                Renter drives the car. Requires driving license verification.
              </p>
            </div>
          </button>

          {/* 2. With Driver Only */}
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'WITH_DRIVER_ONLY'}
            tabIndex={mode === 'WITH_DRIVER_ONLY' ? 0 : -1}
            onClick={() => setMode('WITH_DRIVER_ONLY')}
            onKeyDown={(e) => handleModeKeyDown(e, 'WITH_DRIVER_ONLY')}
            className={`p-4 rounded-2xl border text-left transition-all relative flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary cursor-pointer ${
              mode === 'WITH_DRIVER_ONLY'
                ? 'border-brand-primary bg-brand-50/70 dark:bg-brand-950/40 shadow-sm ring-2 ring-brand-primary'
                : 'border-border-subtle bg-surface-lowest hover:border-border-strong hover:bg-surface-subtle'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                  mode === 'WITH_DRIVER_ONLY'
                    ? 'border-brand-primary bg-brand-primary text-white'
                    : 'border-border-subtle bg-surface-lowest'
                }`}>
                  {mode === 'WITH_DRIVER_ONLY' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </div>
              <h4 className="text-sm font-bold text-text-primary">With Driver Only</h4>
              <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                Professional chauffeur driven. No self-drive allowed.
              </p>
            </div>
          </button>

          {/* 3. Both Options */}
          <button
            type="button"
            role="radio"
            aria-checked={mode === 'BOTH'}
            tabIndex={mode === 'BOTH' ? 0 : -1}
            onClick={() => setMode('BOTH')}
            onKeyDown={(e) => handleModeKeyDown(e, 'BOTH')}
            className={`p-4 rounded-2xl border text-left transition-all relative flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary cursor-pointer ${
              mode === 'BOTH'
                ? 'border-brand-primary bg-brand-50/70 dark:bg-brand-950/40 shadow-sm ring-2 ring-brand-primary'
                : 'border-border-subtle bg-surface-lowest hover:border-border-strong hover:bg-surface-subtle'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Shield className="w-5 h-5" />
                </div>
                <div className={`w-5 h-5 rounded-full border flex items-center justify-center transition-colors ${
                  mode === 'BOTH'
                    ? 'border-brand-primary bg-brand-primary text-white'
                    : 'border-border-subtle bg-surface-lowest'
                }`}>
                  {mode === 'BOTH' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </div>
              </div>
              <h4 className="text-sm font-bold text-text-primary">Both Options</h4>
              <p className="text-xs text-text-secondary mt-1 leading-relaxed">
                Renters choose self-drive or with driver during booking.
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Pricing Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Self Drive Price */}
        {(mode === 'SELF_DRIVE_ONLY' || mode === 'BOTH') && (
          <div>
            <label htmlFor="self-drive-daily-rate" className="block text-sm font-semibold text-text-primary mb-1.5">
              Self Drive Daily Rate (₹) *
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted font-bold pointer-events-none select-none">₹</span>
              <input
                id="self-drive-daily-rate"
                type="number"
                inputMode="numeric"
                min="1"
                required
                value={selfDrivePrice}
                onChange={(e) => setSelfDrivePrice(e.target.value)}
                placeholder="2000"
                className="w-full pl-9 pr-4 py-3 bg-surface-lowest border border-border-subtle rounded-xl text-text-primary text-base font-bold outline-none focus:ring-2 focus:ring-brand-primary focus:border-brand-primary transition placeholder:text-text-muted"
              />
            </div>
            <p className="text-[11px] text-text-muted mt-1">Per calendar day rate for self-drive</p>
          </div>
        )}

        {/* With Driver Price */}
        {(mode === 'WITH_DRIVER_ONLY' || mode === 'BOTH') && (
          <div>
            <label htmlFor="with-driver-daily-rate" className="block text-sm font-semibold text-text-primary mb-1.5">
              With Driver Daily Rate (₹) *
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-text-muted font-bold pointer-events-none select-none">₹</span>
              <input
                id="with-driver-daily-rate"
                type="number"
                inputMode="numeric"
                min="1"
                required
                value={withDriverPrice}
                onChange={(e) => setWithDriverPrice(e.target.value)}
                placeholder="2800"
                className="w-full pl-9 pr-4 py-3 bg-surface-lowest border border-border-subtle rounded-xl text-text-primary text-base font-bold outline-none focus:ring-2 focus:ring-brand-primary focus:border-brand-primary transition placeholder:text-text-muted"
              />
            </div>
            <p className="text-[11px] text-text-muted mt-1">Per calendar day rate including driver service</p>
          </div>
        )}
      </div>

      {/* Driver Notes (visible when With Driver is enabled) */}
      {(mode === 'WITH_DRIVER_ONLY' || mode === 'BOTH') && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="driver-service-notes" className="block text-sm font-semibold text-text-primary">
              Driver Service Notes (Optional)
            </label>
            <span className="text-[11px] text-text-muted font-medium">
              {driverNotes.length}/300
            </span>
          </div>
          <textarea
            id="driver-service-notes"
            rows={3}
            maxLength={300}
            value={driverNotes}
            onChange={(e) => setDriverNotes(e.target.value)}
            placeholder="e.g. 8 hours / 80 km per day. Overtime ₹150/hr. Fuel and tolls to be paid by renter."
            className="w-full px-4 py-2.5 bg-surface-lowest border border-border-subtle rounded-xl text-text-primary text-sm outline-none focus:ring-2 focus:ring-brand-primary focus:border-brand-primary transition placeholder:text-text-muted resize-y"
          />
          <p className="text-[11px] text-text-muted">
            Specify working hours, distance limits, overtime rates, or outstation guidelines.
          </p>
        </div>
      )}

      {/* Availability Synchronization Assurance Callout */}
      <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-xs text-blue-800 dark:text-blue-300">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-blue-600 dark:text-blue-400" />
        <div className="leading-relaxed">
          <strong>Single Calendar Assurance:</strong> Both options share the exact same availability schedule. When booked under either option, dates are automatically blocked across the platform.
        </div>
      </div>

      {error && (
        <p className="text-xs font-bold text-status-danger-text bg-status-danger-bg p-3 rounded-xl border border-status-error-border/40">
          {error}
        </p>
      )}
    </div>
  );
}
