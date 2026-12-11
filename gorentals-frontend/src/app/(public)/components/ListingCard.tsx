'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Car, UserCheck, ShieldCheck, Users, MapPin } from 'lucide-react';
import { getListing, getAvailability } from '@/services/listings';
import { WishlistButton } from '@/components/listing/WishlistButton';

const CATEGORY_LABELS: Record<string, string> = {
  cars: 'Cars & SUVs',
  bikes: 'Bikes & Scooters',
  vans: 'Travel Vans',
  tempo_travellers: 'Tempo Travellers',
  mini_buses: 'Mini Buses',
  buses: 'Tourist Coaches',
};

function formatCategoryLabel(rawCategory?: string | null): string {
  if (!rawCategory) return 'Travel Vehicle';
  const normalized = String(rawCategory).trim().toLowerCase();
  if (CATEGORY_LABELS[normalized]) return CATEGORY_LABELS[normalized];
  return normalized
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

interface ListingCardProps {
  listing?: any;
  item?: any; // For backwards compatibility with ListingGrid.tsx
}

export function ListingCard({ listing, item }: ListingCardProps) {
  // Resolve active listing parameter
  const activeListing = listing || item;
  if (!activeListing) return null;

  // Graceful degradation parameters for unmapped asset arrays
  const fallbackImage = '/assets/images/hero/car.jpg';
  
  // Safe extraction of the image path
  const imageObj = activeListing.images?.[0];
  const displayImage = typeof imageObj === 'string' 
    ? imageObj 
    : (imageObj?.image_url || activeListing.listing_images?.[0]?.image_url || fallbackImage);

  const prefetchData = () => {
    getListing(activeListing.id);
    getAvailability(activeListing.id);
  };

  // Safe extraction of the daily rate & vehicle rental modes
  const categoryStr = String(activeListing.category || '').toLowerCase();
  const driverOption = activeListing.driver_option || (activeListing.offers_with_driver ? 'with_driver' : 'self_drive');
  const offersSelfDrive = driverOption === 'both' || driverOption === 'self_drive' || activeListing.offers_self_drive;
  const offersWithDriver = driverOption === 'both' || driverOption === 'with_driver' || activeListing.offers_with_driver;

  const selfDrivePrice = activeListing.self_drive_rate_paise 
    ? activeListing.self_drive_rate_paise / 100 
    : (activeListing.self_drive_price_per_day ?? activeListing.selfDrivePricePerDay ?? activeListing.price_per_day ?? activeListing.pricePerDay);
    
  const withDriverPrice = activeListing.with_driver_rate_paise 
    ? activeListing.with_driver_rate_paise / 100 
    : (activeListing.with_driver_price_per_day ?? activeListing.withDriverPricePerDay ?? (selfDrivePrice ? Math.round(selfDrivePrice * 1.35) : 0));

  let dailyRate = activeListing.price_per_day ?? activeListing.pricePerDay ?? (activeListing.self_drive_rate_paise ? activeListing.self_drive_rate_paise / 100 : 0);
  let isPriceRange = false;
  if (offersSelfDrive && offersWithDriver && selfDrivePrice && withDriverPrice) {
    dailyRate = Math.min(selfDrivePrice, withDriverPrice);
    if (selfDrivePrice !== withDriverPrice) {
      isPriceRange = true;
    }
  } else if (offersWithDriver && withDriverPrice) {
    dailyRate = withDriverPrice;
  } else if (offersSelfDrive && selfDrivePrice) {
    dailyRate = selfDrivePrice;
  }

  const seating = activeListing.seating_capacity || activeListing.seatingCapacity;
  const transmission = activeListing.transmission;
  const isVerifiedOperator = activeListing.verification_status === 'VERIFIED' || activeListing.owner?.isVerified;

  // Resolve dynamic rating values from database fields
  const ratingCount = Number(activeListing.rating_count || 0);
  const totalRatings = Number(activeListing.total_ratings || 0);
  const averageRating = ratingCount > 0 ? (totalRatings / ratingCount).toFixed(1) : null;

  return (
    <article 
      className="group relative flex flex-col overflow-hidden rounded-3xl border border-[var(--border-subtle)] bg-[var(--surface-lowest)] transition-all duration-300 hover:scale-[1.01] hover:border-indigo-500/40 hover:shadow-xl dark:bg-[var(--surface-lowest)]"
      style={{ containIntrinsicSize: 'auto 420px', contentVisibility: 'auto' }}
    >
      {/* Visual Canvas Container: Implements rigid ratios to eliminate Cumulative Layout Shift (CLS) */}
      <div className="relative aspect-4/3 w-full overflow-hidden bg-[var(--surface-raised)]">
        <Link
          href={`/listings/${activeListing.id}`}
          onMouseEnter={prefetchData}
          aria-label={`View ${activeListing.title || 'vehicle'} photos`}
          className="block relative h-full w-full"
        >
          <Image
            src={displayImage}
            alt={activeListing.title || 'Rental Asset listing'}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
            priority={false}
            className="object-cover object-center transition-transform duration-500 group-hover:scale-105"
          />
        </Link>
        <div className="absolute top-3 left-3 z-10">
          <WishlistButton listingId={activeListing.id} size="sm" />
        </div>
        <div className="pointer-events-none absolute top-4 right-4 z-10 rounded-full bg-[var(--surface-base)]/85 backdrop-blur-md px-3 py-1.5 text-xs font-black tracking-tight text-[var(--text-primary)] border border-[var(--border-subtle)] shadow-sm whitespace-nowrap">
          {isPriceRange && <span className="text-[10px] font-normal text-[var(--text-secondary)] mr-1">From </span>}
          ₹{'\u00A0'}{dailyRate.toLocaleString('en-IN')}{'\u00A0'}<span className="text-[var(--text-tertiary)] font-medium">/ day</span>
        </div>
      </div>

      {/* Content Metadata Area */}
      <div className="flex flex-1 flex-col p-5 space-y-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="inline-block text-xs font-bold tracking-wider text-brand-primary uppercase">
              {formatCategoryLabel(categoryStr)}
            </span>
            {averageRating ? (
              <div className="flex items-center gap-1 text-xs font-bold text-[var(--trust-gold)]">
                <span className="text-amber-500">★</span>
                <span>{averageRating}</span>
                <span className="text-[var(--text-tertiary)] font-normal text-xs">({ratingCount})</span>
              </div>
            ) : activeListing.created_at && (Date.now() - new Date(activeListing.created_at).getTime()) < 30 * 24 * 60 * 60 * 1000 ? (
              <span className="px-2 py-0.5 bg-brand-50 text-brand-700 text-xs font-bold rounded uppercase tracking-wider shrink-0">
                New
              </span>
            ) : null}
          </div>

          {/* Vehicle Metadata & Driver Badges */}
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {seating && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <Users className="w-3 h-3 text-slate-500 shrink-0" />
                <span>{seating} Seats</span>
              </span>
            )}
            {transmission && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <span>{transmission}</span>
              </span>
            )}
            {offersSelfDrive && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/40">
                <Car className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Self Drive</span>
              </span>
            )}
            {offersWithDriver && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/40">
                <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                <span>With Driver</span>
              </span>
            )}
            {isVerifiedOperator && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40">
                <ShieldCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Verified Host</span>
              </span>
            )}
          </div>
          <Link
            href={`/listings/${activeListing.id}`}
            onMouseEnter={prefetchData}
            className="block pt-0.5"
          >
            <h3 className="text-lg font-bold leading-snug tracking-tight text-[var(--text-primary)] group-hover:text-brand-primary transition-colors line-clamp-1">
              {activeListing.title || 'Untitled Rental'}
            </h3>
          </Link>
          {activeListing.city && (
            <div className="flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)]">
              <MapPin className="w-3.5 h-3.5 text-brand-primary shrink-0" aria-hidden="true" />
              <span className="truncate">{activeListing.city}</span>
            </div>
          )}
          <p className="text-xs font-medium text-[var(--text-tertiary)] line-clamp-2">
            {activeListing.description || (activeListing.city ? `Verified rental in ${activeListing.city}` : 'Verified commercial travel vehicle')}
          </p>
        </div>

        {/* Action Footprint Container: Hardened to satisfy WCAG target bounds */}
        <div className="pt-2 mt-auto">
          <Link
            href={`/listings/${activeListing.id}`}
            onMouseEnter={prefetchData}
            className="flex min-h-[44px] w-full items-center justify-center rounded-xl bg-brand-primary px-4 py-2.5 text-sm font-bold tracking-tight text-white transition-colors duration-200 hover:bg-brand-hover active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface-base)]"
            aria-label={`View details for ${activeListing.title || 'listing'}`}
          >
            View Details
          </Link>
        </div>
      </div>
    </article>
  );
}
