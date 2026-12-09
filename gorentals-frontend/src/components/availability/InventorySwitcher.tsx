'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Package, CheckCircle2, PlusCircle, Calendar } from 'lucide-react';
import { InventorySwitcherProps, ListingSummary } from './types';
import { format, parseISO } from 'date-fns';

export function InventorySwitcher({
  listings,
  selectedListingId,
  onSelectListing,
  className = '',
}: InventorySwitcherProps) {
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});

  const handleImageError = (id: string) => {
    setImageErrors((prev) => ({ ...prev, [id]: true }));
  };

  if (listings.length === 0) {
    return (
      <div
        className={`p-6 bg-surface-lowest dark:bg-surface-subtle rounded-2xl border border-dashed border-border-subtle text-center space-y-3 ${className}`}
      >
        <div className="w-10 h-10 rounded-full bg-brand-50 dark:bg-brand-950/50 flex items-center justify-center mx-auto text-brand-primary">
          <Package className="w-5 h-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h3 className="text-xs sm:text-sm font-bold text-text-primary">
            No vehicles in fleet
          </h3>
          <p className="text-xs text-text-secondary max-w-sm mx-auto">
            Add your first vehicle listing to unlock availability and date blocking controls.
          </p>
        </div>
        <Link
          href="/create-listing"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-primary hover:bg-brand-hover text-white text-xs font-bold rounded-xl shadow-sm transition-all min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <PlusCircle className="w-4 h-4" />
          Add Your First Vehicle
        </Link>
      </div>
    );
  }

  const formatNextBooking = (dateStr?: string | null) => {
    if (!dateStr) return null;
    try {
      return format(parseISO(dateStr), 'MMM d');
    } catch {
      return null;
    }
  };

  const liveListings = listings.filter((l) => l.is_published);
  const draftListings = listings.filter((l) => !l.is_published);
  const orderedListings = liveListings.length > 0 || draftListings.length > 0
    ? [...liveListings, ...draftListings]
    : listings;

  const handleKeyDown = (e: React.KeyboardEvent, index: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIndex = (index + 1) % orderedListings.length;
      onSelectListing(orderedListings[nextIndex].id);
      const buttons = document.querySelectorAll<HTMLButtonElement>('[data-inventory-item]');
      buttons[nextIndex]?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIndex = (index - 1 + orderedListings.length) % orderedListings.length;
      onSelectListing(orderedListings[prevIndex].id);
      const buttons = document.querySelectorAll<HTMLButtonElement>('[data-inventory-item]');
      buttons[prevIndex]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      onSelectListing(orderedListings[0].id);
      const buttons = document.querySelectorAll<HTMLButtonElement>('[data-inventory-item]');
      buttons[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      onSelectListing(orderedListings[orderedListings.length - 1].id);
      const buttons = document.querySelectorAll<HTMLButtonElement>('[data-inventory-item]');
      buttons[orderedListings.length - 1]?.focus();
    }
  };

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
          Select Vehicle ({listings.length})
        </span>
        <span className="text-xs text-text-muted hidden sm:inline">
          Tap a vehicle to manage calendar dates
        </span>
      </div>

      <div
        role="region"
        aria-label="Vehicle inventory selector"
        className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin snap-x focus-visible:outline-none"
      >
        {orderedListings.map((listing: ListingSummary, idx: number) => {
          const isSelected = selectedListingId === listing.id;
          const thumbnail = listing.images && listing.images.length > 0 ? listing.images[0] : null;
          const hasImage = thumbnail && !imageErrors[listing.id];
          const nextBookingFormatted = formatNextBooking(listing.nextBookingDate);
          const isDraft = !listing.is_published;
          const isFirstDraft = isDraft && idx === liveListings.length && liveListings.length > 0;

          // Status determination:
          // is_published === true && is_available !== false -> Live
          // is_published === false -> Draft
          // is_available === false -> Paused
          let statusLabel = 'Draft';
          let statusStyle = 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300';
          if (listing.is_published) {
            if (listing.is_available === false) {
              statusLabel = 'Paused';
              statusStyle = 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300';
            } else {
              statusLabel = 'Live';
              statusStyle = 'bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300';
            }
          }

          return (
            <React.Fragment key={listing.id}>
              {isFirstDraft && (
                <div
                  key="drafts-divider"
                  aria-hidden="true"
                  className="snap-start shrink-0 flex items-center justify-center px-1 border-l-2 border-dashed border-amber-300/60 dark:border-amber-700/50 my-1 select-none"
                >
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 px-2 py-1 rounded-md [writing-mode:vertical-lr] rotate-180">
                    Drafts ({draftListings.length})
                  </span>
                </div>
              )}
              <button
                data-inventory-item="true"
                type="button"
                tabIndex={0}
                onClick={() => onSelectListing(listing.id)}
                onKeyDown={(e) => handleKeyDown(e, idx)}
                aria-pressed={isSelected}
                aria-label={`Select ${listing.title}, status ${statusLabel}`}
                className={`snap-start shrink-0 w-64 sm:w-72 p-3 rounded-2xl text-left transition-all relative flex flex-col justify-between min-h-[80px] border touch-manipulation cursor-pointer select-none active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                  isSelected
                    ? 'border-2 border-brand-primary bg-brand-50/40 dark:bg-brand-950/20 shadow-sm ring-1 ring-brand-primary/20'
                    : isDraft
                    ? 'border-dashed border-amber-200 dark:border-amber-900/50 bg-amber-50/20 dark:bg-amber-950/10 hover:border-amber-300 dark:hover:border-amber-700'
                    : 'border-border-subtle bg-surface-lowest dark:bg-surface-subtle hover:border-brand-200 dark:hover:border-slate-700'
                }`}
              >
              <div className="flex items-start gap-3">
                {/* Thumbnail / Icon */}
                <div className="w-12 h-12 rounded-xl bg-surface-base dark:bg-slate-800 overflow-hidden shrink-0 flex items-center justify-center border border-border-subtle/50 relative">
                  {hasImage ? (
                    <Image
                      src={thumbnail}
                      alt={listing.title}
                      width={48}
                      height={48}
                      className="w-full h-full object-cover"
                      onError={() => handleImageError(listing.id)}
                    />
                  ) : (
                    <Package className="w-5 h-5 text-text-muted" aria-hidden="true" />
                  )}
                </div>

                {/* Details */}
                <div className="flex-1 min-w-0 pr-5">
                  <h3 className="text-xs sm:text-sm font-bold text-text-primary truncate">
                    {listing.title}
                  </h3>

                  <div className="flex items-center gap-2 mt-1">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold ${statusStyle}`}
                    >
                      {statusLabel}
                    </span>
                    {listing.price_per_day !== undefined && (
                      <span className="text-xs font-semibold text-text-secondary">
                        ₹{listing.price_per_day}/day
                      </span>
                    )}
                    {(listing.fleetTotalUnits ?? listing.fleet_total_units ?? 1) > 1 && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-brand-50 dark:bg-brand-950/40 text-brand-primary">
                        {listing.fleetActiveUnits ?? listing.fleet_active_units ?? listing.fleetTotalUnits ?? listing.fleet_total_units}/{listing.fleetTotalUnits ?? listing.fleet_total_units} Units
                      </span>
                    )}
                  </div>
                </div>

                {/* Active Checkmark */}
                {isSelected && (
                  <CheckCircle2
                    className="w-5 h-5 text-brand-primary shrink-0 absolute top-3 right-3"
                    aria-hidden="true"
                  />
                )}
              </div>

              {/* Next Booking Info if present */}
              {nextBookingFormatted && (
                <div className="mt-2.5 pt-2 border-t border-border-subtle/50 flex items-center gap-1.5 text-xs text-text-muted">
                  <Calendar className="w-3.5 h-3.5 text-brand-primary" aria-hidden="true" />
                  <span>Next booked: <strong className="text-text-primary">{nextBookingFormatted}</strong></span>
                </div>
              )}
            </button>
          </React.Fragment>
        );
      })}
      </div>
    </div>
  );
}
