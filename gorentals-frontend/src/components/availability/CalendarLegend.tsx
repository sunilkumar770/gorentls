'use client';

import React from 'react';
import { Lock, Minus, AlertTriangle, Check, Clock } from 'lucide-react';
import { CalendarLegendProps } from './types';

export function CalendarLegend({ isMultiUnit = false, className = '' }: CalendarLegendProps) {
  return (
    <div
      role="region"
      aria-label="Calendar state legend"
      className={`p-3 bg-surface-base dark:bg-slate-900/60 rounded-xl border border-border-subtle ${className}`}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 text-xs text-text-secondary">
        {isMultiUnit ? (
          <>
            <div className="flex items-center gap-1.5">
              <span
                className="w-4 h-4 rounded-md bg-emerald-100 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 inline-block"
                aria-hidden="true"
              />
              <span>Available (&gt;30% free)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="w-4 h-4 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 inline-block"
                aria-hidden="true"
              />
              <span>Limited / Maintenance (≤30%)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="w-4 h-4 rounded-md bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 flex items-center justify-center text-rose-700 dark:text-rose-300"
                aria-hidden="true"
              >
                <Lock className="w-2.5 h-2.5" />
              </span>
              <span>Full (0 left)</span>
            </div>
          </>
        ) : (
          <>
            {/* Available */}
            <div className="flex items-center gap-1.5">
              <span
                className="w-4 h-4 rounded-md bg-surface-lowest dark:bg-surface-subtle border border-border-subtle inline-block"
                aria-hidden="true"
              />
              <span>Available</span>
            </div>
          </>
        )}

        {/* Today */}
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-md bg-surface-lowest dark:bg-surface-subtle border-2 border-brand-primary flex items-center justify-center relative"
            aria-hidden="true"
          >
            <span className="w-1 h-1 rounded-full bg-brand-primary" />
          </span>
          <span>Today</span>
        </div>

        {/* Selected Range */}
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-md bg-brand-primary text-white flex items-center justify-center"
            aria-hidden="true"
          >
            <Check className="w-2.5 h-2.5" />
          </span>
          <span>Selected Range</span>
        </div>

        {/* Booking Reserved */}
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-md bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 flex items-center justify-center text-rose-700 dark:text-rose-300"
            aria-hidden="true"
          >
            <Lock className="w-2.5 h-2.5" />
          </span>
          <span>Booking Reserved (Locked)</span>
        </div>

        {/* Pending Review */}
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-md bg-amber-50 dark:bg-amber-950/40 border-2 border-dashed border-amber-400 dark:border-amber-600 flex items-center justify-center text-amber-600 dark:text-amber-400"
            aria-hidden="true"
          >
            <Clock className="w-2.5 h-2.5" />
          </span>
          <span>Pending Review</span>
        </div>

        {/* Manually Blocked */}
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-md bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 flex items-center justify-center text-amber-700 dark:text-amber-300"
            aria-hidden="true"
          >
            <Minus className="w-2.5 h-2.5" />
          </span>
          <span>Manually Blocked</span>
        </div>

        {/* Conflict Overlap */}
        <div className="flex items-center gap-1.5">
          <span
            className="w-4 h-4 rounded-md bg-rose-500/20 dark:bg-rose-950/80 border-2 border-dashed border-rose-500 flex items-center justify-center text-rose-600 dark:text-rose-400"
            aria-hidden="true"
          >
            <AlertTriangle className="w-2.5 h-2.5" />
          </span>
          <span>Conflict Overlap</span>
        </div>
      </div>
    </div>
  );
}
