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
            No gear in inventory
          </h3>
          <p className="text-xs text-text-secondary max-w-sm mx-auto">
            Add your first rental listing to unlock availability and date blocking controls.
          </p>
        </div>
        <Link
          href="/create-listing"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-primary hover:bg-brand-hover text-white text-xs font-bold rounded-xl shadow-sm transition-all min-h-[44px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          <PlusCircle className="w-4 h-4" />
          Add Your First Item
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

  return (
    <div className={`space-y-2.5 ${className}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
          Select Gear ({listings.length})
        </span>
        <span className="text-xs text-text-muted hidden sm:inline">
          Tap an item to manage calendar dates
        </span>
      </div>

      <div
        role="region"
        aria-label="Gear inventory selector"
        className="flex gap-3 overflow-x-auto pb-2 scrollbar-thin snap-x focus-visible:outline-none"
      >
        {listings.map((listing: ListingSummary) => {
          const isSelected = selectedListingId === listing.id;
          const thumbnail = listing.images && listing.images.length > 0 ? listing.images[0] : null;
          const hasImage = thumbnail && !imageErrors[listing.id];
          const nextBookingFormatted = formatNextBooking(listing.nextBookingDate);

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
            <button
              key={listing.id}
              type="button"
              onClick={() => onSelectListing(listing.id)}
              aria-pressed={isSelected}
              aria-label={`Select ${listing.title}, status ${statusLabel}`}
              className={`snap-start shrink-0 w-64 sm:w-72 p-3 rounded-2xl text-left transition-all relative flex flex-col justify-between min-h-[80px] border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                isSelected
                  ? 'border-2 border-brand-primary bg-brand-50/40 dark:bg-brand-950/20 shadow-sm ring-1 ring-brand-primary/20'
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
          );
        })}
      </div>
    </div>
  );
}
