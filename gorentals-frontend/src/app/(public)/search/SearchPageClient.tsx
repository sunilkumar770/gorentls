'use client';

import { useState, useEffect, Suspense, useMemo, useCallback } from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import {
  Search as SearchIcon,
  SlidersHorizontal,
  X,
  Star,
  MapPin,
  ChevronDown,
  Navigation,
  Sparkles,
  Compass,
  RotateCcw,
  Check,
  LocateFixed,
  AlertCircle,
  Package,
  Store,
  ArrowRight,
  ShieldCheck,
  Car,
  UserCheck,
  Bike,
  Truck,
  Bus,
  Users
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { CATEGORIES, CITIES, SEATING_OPTIONS } from '@/constants';
import { cn } from '@/lib/utils';
import { getListings } from '@/services/listings';
import { Listing } from '@/types';
import { WishlistButton } from '@/components/listing/WishlistButton';
import toast from 'react-hot-toast';

const CATEGORY_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  car: Car,
  bike: Bike,
  truck: Truck,
  bus: Bus,
};

// ── Types & Location State Machine Definition ─────────────────────────────────
export type LocationSource = 'none' | 'manual_city' | 'geolocation';
export type GeoPermissionState = 'unknown' | 'prompt' | 'granted' | 'denied' | 'unsupported';
export type GeoStatus = 'idle' | 'requesting' | 'success' | 'error';
export type EmptyStateReason =
  | 'NO_PLATFORM_INVENTORY'
  | 'NO_CITY_INVENTORY'
  | 'NO_RADIUS_MATCHES'
  | 'NO_FILTER_MATCHES';

export interface LocationState {
  source: LocationSource;
  cityName: string;
  localityName?: string;
  lat: number | null;
  lng: number | null;
  permission: GeoPermissionState;
  status: GeoStatus;
  errorMessage?: string | null;
}

// ── Major Metro Data ────────────────────────────────────────────────────────
const POPULAR_INDIAN_CITIES = [
  { name: 'Hyderabad', state: 'Telangana', lat: 17.3850, lng: 78.4867, areas: ['Hitec City', 'Gachibowli', 'Jubilee Hills', 'Kondapur', 'Banjara Hills'] },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, areas: ['Koramangala', 'Indiranagar', 'HSR Layout', 'Whitefield', 'Electronic City'] },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lng: 72.8777, areas: ['Bandra', 'Andheri West', 'Juhu', 'Powai', 'Lower Parel'] },
  { name: 'Delhi NCR', state: 'Delhi', lat: 28.6139, lng: 77.2090, areas: ['Connaught Place', 'Gurugram Cyber Hub', 'Noida Sec 18'] },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, areas: ['T. Nagar', 'Velachery', 'Adyar', 'Anna Nagar'] },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, areas: ['Viman Nagar', 'Koregaon Park', 'Baner'] },
];

const RADIUS_OPTIONS = [
  { value: 0, label: 'Entire City' },
  { value: 10, label: 'Within 10 km' },
  { value: 25, label: 'Within 25 km' },
  { value: 50, label: 'Within 50 km' },
];

// ── Category-Aware Price Ranges for Staged Ranking ───────────────────────────
const CATEGORY_PRICE_BOUNDS: Record<string, { min: number; max: number; median: number }> = {
  cars: { min: 1200, max: 15000, median: 3500 },
  bikes: { min: 300, max: 4000, median: 800 },
  vans: { min: 2500, max: 18000, median: 4500 },
  tempo_travellers: { min: 3500, max: 25000, median: 6500 },
  mini_buses: { min: 6000, max: 35000, median: 10000 },
  buses: { min: 9000, max: 55000, median: 15000 },
};

// ── Haversine Distance Helper (km) ─────────────────────────────────────────
function haversineDistanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function getEffectiveListingPrice(l: Listing, activeRentalMode?: string): number {
  const isCar = l.category && ['cars', 'car'].includes(l.category.toLowerCase());
  if (!isCar) return l.price_per_day || 0;

  const mode = activeRentalMode?.toUpperCase();
  const sd = l.self_drive_price_per_day ?? l.selfDrivePricePerDay;
  const wd = l.with_driver_price_per_day ?? l.withDriverPricePerDay;
  const offersSD = l.offers_self_drive ?? l.offersSelfDrive;
  const offersWD = l.offers_with_driver ?? l.offersWithDriver;

  if (mode === 'SELF_DRIVE' && sd) return sd;
  if (mode === 'WITH_DRIVER' && wd) return wd;

  if (offersSD && offersWD && sd && wd) return Math.min(sd, wd);
  if (offersWD && wd) return wd;
  if (offersSD && sd) return sd;
  return l.price_per_day || 0;
}

// ── Staged Multi-Factor Ranking Engine ──────────────────────────────────────
interface RankableListing extends Listing {
  calculatedDistanceKm?: number | null;
  rankTag?: string | null;
  blendedScore?: number;
}

function calculateStagedRankScore(
  listing: Listing,
  query: string,
  locationState: LocationState,
  maxRadiusKm: number
): { score: number; distanceKm: number | null; rankTag: string | null } {
  let distanceKm: number | null = null;

  // Compute distance ONLY if real coordinates exist
  if (
    locationState.source === 'geolocation' &&
    locationState.lat != null &&
    locationState.lng != null &&
    listing.latitude != null &&
    listing.longitude != null
  ) {
    distanceKm = haversineDistanceKm(
      locationState.lat,
      locationState.lng,
      listing.latitude,
      listing.longitude
    );
  }

  // 1. Proximity Score (0.0 to 1.0)
  let proximityScore = 0.5; // neutral fallback when no GPS coordinates exist
  if (distanceKm != null) {
    const radius = maxRadiusKm > 0 ? maxRadiusKm : 30;
    proximityScore = Math.max(0, 1 - distanceKm / radius);
  }

  // 2. Rating & Volume Score (Phase 1: Neutral if ratings are absent)
  let ratingScore = 0.5;
  const ratingCount = listing.rating_count || 0;
  const totalRatings = listing.total_ratings || 0;
  if (ratingCount > 0 && totalRatings > 0) {
    const avgRating = totalRatings / ratingCount;
    const volMultiplier = Math.min(1.0, ratingCount / 8);
    ratingScore = (avgRating / 5.0) * (0.7 + 0.3 * volMultiplier);
  }

  // 3. Category-Aware Price Fit Score
  let priceScore = 0.5;
  if (listing.price_per_day) {
    const catBounds = CATEGORY_PRICE_BOUNDS[listing.category?.toLowerCase() || 'cars'] || {
      min: 500,
      max: 10000,
      median: 2000,
    };
    const diff = Math.abs(listing.price_per_day - catBounds.median);
    priceScore = Math.max(0.2, 1 - diff / catBounds.max);
  }

  // 4. Trust & Verification Score
  const isVerified =
    listing.is_address_verified || listing.stores?.verification_status === 'APPROVED';
  const trustScore = isVerified ? 1.0 : 0.6;

  // 5. Query Relevance Score
  let relevanceScore = 1.0;
  if (query && query.trim()) {
    const q = query.toLowerCase();
    const titleMatch = listing.title.toLowerCase().includes(q);
    const descMatch = listing.description?.toLowerCase().includes(q);
    const catMatch = listing.category?.toLowerCase().includes(q);
    relevanceScore = titleMatch ? 1.0 : descMatch ? 0.75 : catMatch ? 0.85 : 0.2;
  }

  // Weighted Score Computation
  const score =
    relevanceScore * 0.35 +
    proximityScore * 0.25 +
    ratingScore * 0.20 +
    trustScore * 0.10 +
    priceScore * 0.10;

  // Truthful Visual Rank Tag (Gated strictly by data availability)
  let rankTag: string | null = null;
  if (distanceKm != null && distanceKm <= 3.5 && score > 0.7) {
    rankTag = 'Best Match Near You';
  } else if (ratingCount >= 3 && totalRatings / ratingCount >= 4.7) {
    rankTag = 'Top Rated Nearby';
  } else if (isVerified) {
    rankTag = 'Verified Store';
  }

  return { score, distanceKm, rankTag };
}

// ── Listing Card Component ──────────────────────────────────────────────────
function SearchListingCard({
  listing,
  locationState,
  isAvailable = true,
  activeRentalMode,
}: {
  listing: RankableListing;
  locationState: LocationState;
  isAvailable?: boolean;
  activeRentalMode?: string;
}) {
  const image = listing.listing_images?.[0]?.image_url || '/placeholder-listing.jpg';
  const ownerName = listing.stores?.store_name || listing.owner?.fullName || 'Verified Store';
  const displayLocation = listing.locality || listing.city || listing.stores?.store_city || 'Hyderabad';
  const isVerified = listing.is_address_verified || listing.stores?.verification_status === 'APPROVED';

  // Distance badge renders ONLY when geolocation is active and valid coordinates exist
  const showDistanceBadge =
    locationState.source === 'geolocation' &&
    locationState.lat != null &&
    listing.calculatedDistanceKm != null;

  return (
    <Link
      href={`/listings/${listing.id}`}
      className={cn(
        'block group transition-all duration-200',
        !isAvailable && 'opacity-65 grayscale-[15%]'
      )}
    >
      <article className="flex flex-col gap-2.5 cursor-pointer relative bg-white dark:bg-slate-900 rounded-2xl p-2.5 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-md hover:border-indigo-200 transition">
        {/* Product Photo */}
        <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-100 dark:border-slate-800">
          <Image
            src={image}
            alt={listing.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
            sizes="(max-width:768px) 100vw, (max-width:1200px) 50vw, 33vw"
          />

          {/* Top Right: Wishlist Button */}
          <div className="absolute top-2.5 right-2.5 z-10">
            <WishlistButton listingId={listing.id} size="sm" />
          </div>

          {/* Top Left: Rank Tag / Availability Badge */}
          <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 z-10 items-start">
            {!isAvailable ? (
              <span className="bg-rose-600 text-white rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wider shadow-md">
                Booked / Unavailable
              </span>
            ) : listing.rankTag ? (
              <span className="bg-indigo-600/95 backdrop-blur text-white rounded-full px-2.5 py-1 text-xs font-bold tracking-wide shadow-md flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-300" />
                {listing.rankTag}
              </span>
            ) : null}
          </div>

          {/* Bottom Left: Distance Badge (Gated strictly behind GPS) */}
          {showDistanceBadge ? (
            <div className="absolute bottom-2.5 left-2.5 bg-slate-900/85 backdrop-blur text-white rounded-full px-2.5 py-1 text-xs font-semibold flex items-center gap-1 shadow-sm border border-white/20">
              <Navigation className="w-3 h-3 text-emerald-400 fill-emerald-400" />
              <span>{listing.calculatedDistanceKm} km away</span>
            </div>
          ) : (
            isVerified && (
              <div className="absolute bottom-2.5 left-2.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur rounded-full px-2.5 py-1 flex items-center gap-1 shadow-sm border border-slate-200/50">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Verified Store
                </span>
              </div>
            )
          )}
        </div>

        {/* Details & Pricing */}
        <div className="flex flex-col gap-1 px-1 py-0.5">
          <div className="flex justify-between items-start">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white truncate pr-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
              {listing.title}
            </h3>
            {listing.rating_count && listing.rating_count > 0 && listing.total_ratings ? (
              <div className="flex items-center gap-1 shrink-0">
                <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {(listing.total_ratings / listing.rating_count).toFixed(1)}
                </span>
                <span className="text-xs text-slate-500">({listing.rating_count})</span>
              </div>
            ) : listing.created_at &&
              Date.now() - new Date(listing.created_at).getTime() < 30 * 24 * 60 * 60 * 1000 ? (
              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-xs font-bold rounded uppercase tracking-wider shrink-0">
                New
              </span>
            ) : null}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
            <span>{displayLocation}</span>
            {ownerName && <span className="text-slate-400">· {ownerName}</span>}
          </p>

          {/* Car Driving Option Badges */}
          {listing.category && ['cars', 'car'].includes(listing.category.toLowerCase()) && (
            <div className="flex flex-wrap gap-1.5 mt-0.5">
              {(listing.offers_self_drive ?? listing.offersSelfDrive) && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200/60 dark:border-blue-800/40">
                  <Car className="w-3 h-3 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Self Drive</span>
                </span>
              )}
              {(listing.offers_with_driver ?? listing.offersWithDriver) && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200/60 dark:border-purple-800/40">
                  <UserCheck className="w-3 h-3 text-purple-600 dark:text-purple-400 shrink-0" />
                  <span>With Driver</span>
                </span>
              )}
            </div>
          )}

          <div className="mt-1 flex items-baseline justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-baseline gap-1 whitespace-nowrap">
              {(() => {
                const isCar = listing.category && ['cars', 'car'].includes(listing.category.toLowerCase());
                const offersSD = listing.offers_self_drive ?? listing.offersSelfDrive;
                const offersWD = listing.offers_with_driver ?? listing.offersWithDriver;
                const sdPrice = listing.self_drive_price_per_day ?? listing.selfDrivePricePerDay;
                const wdPrice = listing.with_driver_price_per_day ?? listing.withDriverPricePerDay;
                const mode = activeRentalMode?.toUpperCase();
                let displayPrice = listing.price_per_day || 0;
                let isRange = false;
                if (isCar) {
                  if (mode === 'SELF_DRIVE' && sdPrice) {
                    displayPrice = sdPrice;
                  } else if (mode === 'WITH_DRIVER' && wdPrice) {
                    displayPrice = wdPrice;
                  } else if (offersSD && offersWD && sdPrice && wdPrice) {
                    displayPrice = Math.min(sdPrice, wdPrice);
                    if (sdPrice !== wdPrice) isRange = true;
                  } else if (offersWD && wdPrice) {
                    displayPrice = wdPrice;
                  } else if (offersSD && sdPrice) {
                    displayPrice = sdPrice;
                  }
                }
                return (
                  <>
                    {isRange && <span className="text-xs font-medium text-slate-500 mr-0.5">From</span>}
                    <span className="text-base font-bold text-slate-900 dark:text-white whitespace-nowrap">
                      ₹{'\u00A0'}{(displayPrice || 0).toLocaleString('en-IN')}
                    </span>
                  </>
                );
              })()}
              <span className="text-xs text-slate-500">/day</span>
            </div>
            {listing.category && (
              <span className="text-xs font-medium text-slate-500 capitalize bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                {listing.category}
              </span>
            )}
          </div>
        </div>
      </article>
    </Link>
  );
}

// ── Location Selector Modal (Popover & Bottom Sheet) ────────────────────────
function LocationSelectorModal({
  isOpen,
  onClose,
  locationState,
  onSelectCity,
  onDetectGps,
}: {
  isOpen: boolean;
  onClose: () => void;
  locationState: LocationState;
  onSelectCity: (city: string, locality?: string, lat?: number, lng?: number) => void;
  onDetectGps: () => void;
}) {
  const [searchInput, setSearchInput] = useState('');

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filteredCities = POPULAR_INDIAN_CITIES.filter(
    c =>
      c.name.toLowerCase().includes(searchInput.toLowerCase()) ||
      c.state.toLowerCase().includes(searchInput.toLowerCase()) ||
      c.areas.some(a => a.toLowerCase().includes(searchInput.toLowerCase()))
  );

  return (
    <div className="fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-5 border border-slate-200 dark:border-slate-800 max-h-[85vh] overflow-y-auto">
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Choose Location</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Select your city or enable GPS to explore nearby rentals.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close location modal"
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* GPS CTA */}
        <button
          onClick={() => {
            onDetectGps();
            onClose();
          }}
          disabled={locationState.status === 'requesting'}
          className="w-full flex items-center justify-between p-4 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition group text-left"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0 shadow-sm">
              {locationState.status === 'requesting' ? (
                <RotateCcw className="w-5 h-5 animate-spin" />
              ) : (
                <Navigation className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-sm font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                Use My Current Location (GPS)
                {locationState.source === 'geolocation' && (
                  <span className="text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                    Active ✓
                  </span>
                )}
              </p>
              <p className="text-xs text-indigo-700/80 dark:text-indigo-300 mt-0.5">
                Enables precise distance calculations for pickup & return.
              </p>
            </div>
          </div>
          <LocateFixed className="w-4 h-4 text-indigo-600 group-hover:scale-110 transition shrink-0 ml-2" />
        </button>

        {/* Search Input */}
        <div className="relative">
          <SearchIcon className="absolute left-3.5 top-3.5 w-4 h-4 text-slate-400" />
          <input
            type="text"
            value={searchInput}
            onChange={e => setSearchInput(e.target.value)}
            placeholder="Search city or area (e.g. Hitec City, Koramangala)..."
            className="w-full h-11 pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-600 transition"
          />
          {searchInput && (
            <button
              onClick={() => setSearchInput('')}
              className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Quick Indian Cities */}
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5">
            Popular Cities in India
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {filteredCities.map(city => {
              const isSelected =
                locationState.source === 'manual_city' &&
                locationState.cityName.toLowerCase() === city.name.toLowerCase();
              return (
                <button
                  key={city.name}
                  onClick={() => {
                    onSelectCity(city.name, city.areas[0], city.lat, city.lng);
                    onClose();
                  }}
                  className={cn(
                    'flex flex-col items-start p-3 rounded-xl border text-left transition',
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 hover:border-indigo-300 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-sm font-bold">{city.name}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                  </div>
                  <span className="text-xs text-slate-400 truncate w-full mt-0.5">
                    {city.areas.slice(0, 2).join(', ')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* All Supported Cities */}
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
            All Cities
          </p>
          <div className="flex flex-wrap gap-1.5">
            {CITIES.map(c => (
              <button
                key={c}
                onClick={() => {
                  onSelectCity(c);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 transition"
              >
                {c}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Search Content Main Engine ──────────────────────────────────────────────
function SearchPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const updateUrl = useCallback((newParams: { q?: string; category?: string; city?: string; sort?: string; rentalMode?: string }) => {
    const params = new URLSearchParams(searchParams.toString());
    if (newParams.q !== undefined) {
      if (newParams.q.trim()) params.set('q', newParams.q.trim());
      else params.delete('q');
    }
    if (newParams.category !== undefined) {
      if (newParams.category) params.set('category', newParams.category);
      else params.delete('category');
    }
    if (newParams.city !== undefined) {
      if (newParams.city) params.set('city', newParams.city);
      else params.delete('city');
    }
    if (newParams.sort !== undefined) {
      if (newParams.sort && newParams.sort !== 'best_match') params.set('sort', newParams.sort);
      else params.delete('sort');
    }
    if (newParams.rentalMode !== undefined) {
      if (newParams.rentalMode) params.set('rental_mode', newParams.rentalMode);
      else params.delete('rental_mode');
    }
    const newQuery = params.toString();
    const newUrl = newQuery ? `${pathname}?${newQuery}` : pathname;
    router.replace(newUrl, { scroll: false });
  }, [pathname, router, searchParams]);

  const [rawListings, setRawListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filter States
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [submitted, setSubmitted] = useState(searchParams.get('q') ?? '');
  const [category, setCategory] = useState(searchParams.get('category') ?? '');
  const [sort, setSort] = useState<string>(searchParams.get('sort') || 'best_match');
  const [rentalMode, setRentalMode] = useState<string>(searchParams.get('rental_mode') || searchParams.get('rentalMode') || '');
  const [radiusKm, setRadiusKm] = useState<number>(0); // Default 0 (Entire City) for pre-launch safety

  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);

  // Truthful Location State Machine
  const rawCityParam = searchParams.get('city');
  const normalizedInitialCity =
    rawCityParam?.trim().toUpperCase() === 'ALL' ? '' : rawCityParam || 'Hyderabad';

  const [locationState, setLocationState] = useState<LocationState>({
    source: 'manual_city',
    cityName: normalizedInitialCity,
    localityName: undefined,
    lat: null,
    lng: null,
    permission: 'unknown',
    status: 'idle',
    errorMessage: null,
  });

  // Reset scroll to top on navigation to /search
  useEffect(() => {
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, []);

  // Sync Search URL Parameters
  useEffect(() => {
    setQuery(searchParams.get('q') ?? '');
    setSubmitted(searchParams.get('q') ?? '');
    setCategory(searchParams.get('category') ?? '');
    setSort(searchParams.get('sort') || 'best_match');
    setRentalMode(searchParams.get('rental_mode') || searchParams.get('rentalMode') || '');
    const c = searchParams.get('city');
    if (c) {
      const normalizedCity = c.trim().toUpperCase() === 'ALL' ? '' : c;
      setLocationState(prev => ({
        ...prev,
        source: 'manual_city',
        cityName: normalizedCity,
        lat: null,
        lng: null,
      }));
    } else {
      setLocationState(prev =>
        prev.source === 'manual_city' && prev.cityName !== ''
          ? { ...prev, cityName: '' }
          : prev
      );
    }
  }, [searchParams]);

  // GPS Auto-Detection Handler
  const handleDetectGps = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationState(prev => ({
        ...prev,
        permission: 'unsupported',
        status: 'error',
        errorMessage: 'Geolocation is not supported by your browser',
      }));
      toast.error('Geolocation is not supported by your browser.');
      return;
    }

    setLocationState(prev => ({ ...prev, status: 'requesting', errorMessage: null }));

    navigator.geolocation.getCurrentPosition(
      async position => {
        const { latitude, longitude } = position.coords;

        try {
          const res = await fetch('/api/location/reverse-geocode', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ lat: latitude, lng: longitude, source: 'geolocation' }),
          });
          const json = await res.json();

          if (json.success && json.data) {
            setLocationState({
              source: 'geolocation',
              cityName: json.data.city || 'Hyderabad',
              localityName: json.data.locality || 'Current Location',
              lat: latitude,
              lng: longitude,
              permission: 'granted',
              status: 'success',
              errorMessage: null,
            });
          } else {
            setLocationState({
              source: 'geolocation',
              cityName: 'Hyderabad',
              localityName: 'Current Location',
              lat: latitude,
              lng: longitude,
              permission: 'granted',
              status: 'success',
              errorMessage: null,
            });
          }
        } catch {
          setLocationState({
            source: 'geolocation',
            cityName: 'Hyderabad',
            localityName: 'Current Location',
            lat: latitude,
            lng: longitude,
            permission: 'granted',
            status: 'success',
            errorMessage: null,
          });
        }
      },
      error => {
        const permState: GeoPermissionState =
          error.code === error.PERMISSION_DENIED ? 'denied' : 'unknown';
        setLocationState(prev => ({
          ...prev,
          permission: permState,
          status: 'error',
          errorMessage: error.message,
        }));
        if (error.code === error.PERMISSION_DENIED) {
          toast.error('Location permission denied. You can select your city manually.');
        } else {
          toast.error('Could not access current GPS location.');
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }, []);

  const handleSelectCity = (cityName: string, localityName?: string, lat?: number, lng?: number) => {
    setLocationState({
      source: 'manual_city',
      cityName,
      localityName,
      lat: lat ?? null,
      lng: lng ?? null,
      permission: locationState.permission,
      status: 'idle',
      errorMessage: null,
    });
    updateUrl({ city: cityName || 'ALL' });
  };

  // Fetch Listings API Call
  useEffect(() => {
    let cancelled = false;
    const fetchListings = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getListings({
          category,
          city:
            locationState.source === 'geolocation' || !locationState.cityName
              ? undefined
              : locationState.cityName,
          rental_mode: rentalMode || undefined,
        });

        if (!cancelled) {
          setRawListings(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError('Failed to load listings. Please try again.');
          console.error(err);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchListings();
    return () => {
      cancelled = true;
    };
  }, [category, locationState.cityName, locationState.source, rentalMode]);

  const listings = useMemo(() => {
    if (!submitted) return rawListings;
    const needle = submitted.toLowerCase();
    return rawListings.filter(
      l =>
        l.title.toLowerCase().includes(needle) ||
        l.description?.toLowerCase().includes(needle)
    );
  }, [rawListings, submitted]);

  // Dynamic Truthful Sort Engine Options
  const sortOptions = useMemo(() => {
    const isGpsActive = locationState.source === 'geolocation' && locationState.lat != null;
    const isCityActive = locationState.source === 'manual_city' && Boolean(locationState.cityName);

    return [
      {
        value: 'best_match',
        label: isGpsActive
          ? '✨ Best Match Near You'
          : isCityActive
          ? `✨ Best Match in ${locationState.cityName}`
          : '🔥 Recommended',
      },
      {
        value: 'distance_asc',
        label: isGpsActive ? '📍 Nearest First' : '📍 Distance (GPS required)',
        disabled: !isGpsActive,
      },
      { value: 'rating', label: '⭐ Top Rated' },
      { value: 'price_asc', label: '₹ Price: Low to High' },
      { value: 'price_desc', label: '₹ Price: High to Low' },
      { value: 'newest', label: '🔥 Newest First' },
    ];
  }, [locationState]);

  // Staged Multi-Factor Ranking Computation
  const rankedListings = useMemo(() => {
    const scoredListings: RankableListing[] = listings.map(listing => {
      const { score, distanceKm, rankTag } = calculateStagedRankScore(
        listing,
        submitted,
        locationState,
        radiusKm
      );
      return {
        ...listing,
        blendedScore: score,
        calculatedDistanceKm: distanceKm,
        rankTag,
      };
    });

    let result = scoredListings;
    if (radiusKm > 0 && locationState.lat != null && locationState.lng != null) {
      const radiusFiltered = result.filter(
        l => l.calculatedDistanceKm == null || l.calculatedDistanceKm <= radiusKm
      );
      if (radiusFiltered.length > 0) result = radiusFiltered;
    }

    return [...result].sort((a, b) => {
      if (sort === 'best_match') {
        return (b.blendedScore || 0) - (a.blendedScore || 0);
      }
      if (sort === 'distance_asc' && locationState.source === 'geolocation') {
        if (a.calculatedDistanceKm != null && b.calculatedDistanceKm != null) {
          return a.calculatedDistanceKm - b.calculatedDistanceKm;
        }
        if (a.calculatedDistanceKm != null) return -1;
        if (b.calculatedDistanceKm != null) return 1;
        return 0;
      }
      if (sort === 'price_asc') {
        return getEffectiveListingPrice(a, rentalMode) - getEffectiveListingPrice(b, rentalMode);
      }
      if (sort === 'price_desc') {
        return getEffectiveListingPrice(b, rentalMode) - getEffectiveListingPrice(a, rentalMode);
      }
      if (sort === 'rating') {
        const rateA =
          a.rating_count && a.rating_count > 0 && a.total_ratings
            ? a.total_ratings / a.rating_count
            : 0;
        const rateB =
          b.rating_count && b.rating_count > 0 && b.total_ratings
            ? b.total_ratings / b.rating_count
            : 0;
        return rateB - rateA;
      }
      if (sort === 'newest') {
        return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
      }
      return 0;
    });
  }, [listings, submitted, locationState, radiusKm, sort, rentalMode]);

  // Classified Empty State Resolver
  const emptyStateReason: EmptyStateReason = useMemo(() => {
    if (listings.length === 0 && !submitted && !category) {
      return 'NO_PLATFORM_INVENTORY';
    }
    if (listings.length === 0 && !submitted) {
      return 'NO_CITY_INVENTORY';
    }
    if (radiusKm > 0 && rankedListings.length === 0 && listings.length > 0) {
      return 'NO_RADIUS_MATCHES';
    }
    return 'NO_FILTER_MATCHES';
  }, [listings, submitted, category, radiusKm, rankedListings]);

  // Truthful Location Pill Label
  const locationPillLabel = useMemo(() => {
    if (locationState.source === 'geolocation') {
      return locationState.localityName || 'Current Location (GPS)';
    }
    return locationState.cityName || 'All Cities';
  }, [locationState]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(query);
    updateUrl({ q: query });
  };

  const clearSearch = () => {
    setQuery('');
    setSubmitted('');
    updateUrl({ q: '' });
  };

  const handleCategorySelect = (selectedCategory: string) => {
    setCategory(selectedCategory);
    updateUrl({ category: selectedCategory });
  };

  const clearFilters = () => {
    setCategory('');
    setRadiusKm(0);
    setRentalMode('');
    setQuery('');
    setSubmitted('');
    updateUrl({ q: '', category: '', rentalMode: '' });
  };

  return (
    <div className="min-h-dvh bg-slate-50/60 dark:bg-slate-950 pb-20 pt-11 md:pt-0">
      {/* ── TOP HEADER / NAVIGATION BAR ───────────────────────────────── */}
      <header className="md:sticky top-16 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-xs transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 space-y-3">
          {/* DESKTOP ROW */}
          <div className="hidden md:flex items-center gap-3">
            <form onSubmit={handleSearchSubmit} className="flex-1 relative">
              <SearchIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search cars, bikes, tempo travellers, tourist buses..."
                className="w-full h-11 pl-10 pr-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white transition"
              />
              {query && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>

            {/* Location Selector Button */}
            <button
              type="button"
              onClick={() => setIsLocationModalOpen(true)}
              className="h-11 px-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 transition shrink-0 group"
            >
              <div className="p-1 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-600 shrink-0">
                <MapPin className="w-3.5 h-3.5" />
              </div>
              <div className="flex flex-col items-start text-left leading-tight">
                <span className="text-xs text-slate-400 font-bold uppercase tracking-wider">
                  Location
                </span>
                <span className="text-xs font-bold truncate max-w-[140px]">
                  {locationPillLabel}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:translate-y-0.5 transition" />
            </button>

            {/* Quick GPS Button */}
            <button
              type="button"
              onClick={handleDetectGps}
              disabled={locationState.status === 'requesting'}
              title="Use browser GPS location"
              className={cn(
                'h-11 px-3.5 rounded-2xl border text-xs font-bold flex items-center gap-1.5 transition shrink-0',
                locationState.source === 'geolocation'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
              )}
            >
              {locationState.status === 'requesting' ? (
                <RotateCcw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Navigation className="w-3.5 h-3.5 text-indigo-600 fill-indigo-600" />
              )}
              <span>{locationState.source === 'geolocation' ? 'GPS Active ✓' : 'GPS'}</span>
            </button>
          </div>

          {/* MOBILE ROW */}
          <div className="flex md:hidden flex-col gap-2.5">
            <form onSubmit={handleSearchSubmit} className="relative w-full">
              <SearchIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
              <input
                type="text"
                data-testid="search-keyword-input"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search cars, bikes, tempo travellers..."
                className="w-full h-11 min-h-[44px] pl-10 pr-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-600"
              />
              {query && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="absolute right-3 top-2.5 text-slate-400"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsLocationModalOpen(true)}
                className="flex-1 h-11 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-between truncate active:scale-[0.98] transition-transform cursor-pointer"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <MapPin className="w-4 h-4 text-indigo-600 shrink-0" />
                  <span className="truncate">{locationPillLabel}</span>
                </span>
                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDetectGps}
                disabled={locationState.status === 'requesting'}
                className="h-11 min-h-[44px] px-4 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0 shadow-xs active:scale-[0.98] transition-transform cursor-pointer"
              >
                {locationState.status === 'requesting' ? (
                  <RotateCcw className="w-4 h-4 animate-spin" />
                ) : (
                  <Navigation className="w-4 h-4 fill-white" />
                )}
                <span>GPS</span>
              </button>
            </div>
          </div>

          {/* CATEGORY CHIPS */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1 pb-1">
            <button
              onClick={() => handleCategorySelect('')}
              className={cn(
                'px-4 py-2.5 min-h-[44px] rounded-full text-xs font-semibold whitespace-nowrap transition border active:scale-95 flex items-center justify-center cursor-pointer',
                category === ''
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
              )}
            >
              All Categories
            </button>
            {CATEGORIES.map(c => {
              const isActive = category === c.value;
              return (
                <button
                  key={c.value}
                  onClick={() => handleCategorySelect(isActive ? '' : c.value)}
                  className={cn(
                    'px-4 py-2.5 min-h-[44px] rounded-full text-xs font-semibold whitespace-nowrap transition flex items-center gap-1.5 border active:scale-95 cursor-pointer',
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                  )}
                >
                  {(() => {
                    const IconComp = CATEGORY_ICONS[c.icon];
                    return IconComp ? <IconComp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : null;
                  })()}
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* ── MAIN CONTENT CONTAINER ────────────────────────────────────── */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-7">
        {/* Dismissible Active Filter Chips */}
        {(rentalMode || category || radiusKm > 0 || submitted) && (
          <div className="flex flex-wrap items-center gap-2 mb-4" role="region" aria-label="Active filters">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 mr-1">
              Active filters:
            </span>

            {category && (
              <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 min-h-[36px] rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                <span>{CATEGORIES.find(c => c.value === category)?.label || category}</span>
                <button
                  type="button"
                  onClick={() => handleCategorySelect('')}
                  className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] rounded-full hover:bg-indigo-100 dark:hover:bg-indigo-900/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
                  aria-label="Remove category filter"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            {rentalMode === 'SELF_DRIVE' && (
              <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 min-h-[36px] rounded-full text-xs font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                <Car className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Self-Drive</span>
                <button
                  type="button"
                  onClick={() => {
                    setRentalMode('');
                    updateUrl({ rentalMode: '' });
                  }}
                  className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] rounded-full hover:bg-blue-100 dark:hover:bg-blue-900/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
                  aria-label="Remove Self-Drive filter"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            {rentalMode === 'WITH_DRIVER' && (
              <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 min-h-[36px] rounded-full text-xs font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                <UserCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>With Driver</span>
                <button
                  type="button"
                  onClick={() => {
                    setRentalMode('');
                    updateUrl({ rentalMode: '' });
                  }}
                  className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] rounded-full hover:bg-purple-100 dark:hover:bg-purple-900/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 cursor-pointer"
                  aria-label="Remove With Driver filter"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            {radiusKm > 0 && (
              <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 min-h-[36px] rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Within {radiusKm} km</span>
                <button
                  type="button"
                  onClick={() => setRadiusKm(0)}
                  className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] rounded-full hover:bg-emerald-100 dark:hover:bg-emerald-900/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 cursor-pointer"
                  aria-label="Remove radius filter"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            {submitted && (
              <span className="inline-flex items-center gap-1.5 pl-3 pr-1.5 min-h-[36px] rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                <span>&ldquo;{submitted}&rdquo;</span>
                <button
                  type="button"
                  onClick={clearSearch}
                  className="inline-flex items-center justify-center min-w-[28px] min-h-[28px] rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 cursor-pointer"
                  aria-label={`Remove search keyword ${submitted}`}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            <button
              type="button"
              onClick={clearFilters}
              aria-label="Clear all active filters"
              className="inline-flex items-center min-h-[36px] px-3 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 transition cursor-pointer"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Sub-Header Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
              <span>Rental Listings in {locationPillLabel}</span>
              <span className="text-sm font-normal text-slate-500">
                {loading
                  ? '(Searching...)'
                  : `(${rankedListings.length} ${rankedListings.length === 1 ? 'item' : 'items'})`}
              </span>
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-indigo-600" />
              <span>
                Showing results for{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {locationPillLabel}
                </strong>
              </span>
              {locationState.source === 'geolocation' && (
                <span className="bg-emerald-100 text-emerald-800 text-xs font-bold px-2 py-0.5 rounded-full">
                  GPS High Precision
                </span>
              )}
            </p>
          </div>

          {/* Filter & Sort Controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Radius Filter (Enabled only when GPS active) */}
            {locationState.source === 'geolocation' && (
              <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs">
                <Compass className="w-3.5 h-3.5 text-indigo-600" />
                <span className="text-slate-500 font-medium mr-1">Radius:</span>
                <select
                  value={radiusKm}
                  onChange={e => setRadiusKm(Number(e.target.value))}
                  className="bg-transparent text-slate-900 dark:text-white font-semibold outline-none cursor-pointer"
                >
                  {RADIUS_OPTIONS.map(r => (
                    <option key={r.value} value={r.value} className="bg-white dark:bg-slate-900">
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Dynamic Truthful Sort Dropdown */}
            <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
              <span className="text-slate-500 font-medium mr-1">Sort:</span>
              <select
                value={sort}
                onChange={e => {
                  setSort(e.target.value);
                  updateUrl({ sort: e.target.value });
                }}
                className="bg-transparent text-slate-900 dark:text-white font-semibold outline-none cursor-pointer"
              >
                {sortOptions.map(s => (
                  <option
                    key={s.value}
                    value={s.value}
                    disabled={s.disabled}
                    className="bg-white dark:bg-slate-900"
                  >
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Driving Option Filter: Segmented quick-pills */}
            {(!category || ['cars', 'car'].includes(category.toLowerCase())) && (
              <div 
                role="group" 
                aria-label="Filter car driving options"
                className="flex items-center bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-0.5 text-xs shadow-xs"
              >
                <button
                  type="button"
                  aria-pressed={!rentalMode}
                  onClick={() => {
                    setRentalMode('');
                    updateUrl({ rentalMode: '' });
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded-lg font-bold text-xs transition-colors",
                    !rentalMode ? "bg-indigo-600 text-white shadow-xs" : "bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  All Drive
                </button>
                <button
                  type="button"
                  aria-pressed={rentalMode === 'SELF_DRIVE'}
                  onClick={() => {
                    const next = rentalMode === 'SELF_DRIVE' ? '' : 'SELF_DRIVE';
                    setRentalMode(next);
                    updateUrl({ rentalMode: next });
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded-lg font-bold text-xs transition-colors flex items-center gap-1",
                    rentalMode === 'SELF_DRIVE' ? "bg-blue-600 text-white shadow-xs" : "bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  <Car className="w-3.5 h-3.5 shrink-0" />
                  <span>Self Drive</span>
                </button>
                <button
                  type="button"
                  aria-pressed={rentalMode === 'WITH_DRIVER'}
                  onClick={() => {
                    const next = rentalMode === 'WITH_DRIVER' ? '' : 'WITH_DRIVER';
                    setRentalMode(next);
                    updateUrl({ rentalMode: next });
                  }}
                  className={cn(
                    "px-2.5 py-1 rounded-lg font-bold text-xs transition-colors flex items-center gap-1",
                    rentalMode === 'WITH_DRIVER' ? "bg-purple-600 text-white shadow-xs" : "bg-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  )}
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>With Driver</span>
                </button>
              </div>
            )}

            {(category || radiusKm > 0 || rentalMode) && (
              <button
                onClick={clearFilters}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300 px-2 py-1"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* ── LISTINGS GRID / CLASSIFIED EMPTY STATES ─────────────────── */}
        {loading ? (
          /* Skeleton Loading */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-800 space-y-3 animate-pulse"
              >
                <div className="w-full aspect-[4/3] bg-slate-200 dark:bg-slate-800 rounded-xl" />
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : error ? (
          /* Error State */
          <div className="p-8 text-center bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 text-rose-600">
            <AlertCircle className="w-8 h-8 mx-auto mb-2" />
            <p className="font-semibold">{error}</p>
            <button
              onClick={() => window.location.reload()}
              className="mt-4 px-4 py-2 bg-indigo-600 text-white rounded-xl text-xs font-semibold"
            >
              Retry Search
            </button>
          </div>
        ) : rankedListings.length === 0 ? (
          /* CLASSIFIED EMPTY STATE RESOLVER */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 sm:p-12 text-center border border-slate-200 dark:border-slate-800 shadow-sm max-w-xl mx-auto space-y-4 my-8">
            {emptyStateReason === 'NO_PLATFORM_INVENTORY' ? (
              <>
                <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 flex items-center justify-center mx-auto">
                  <Store className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    GoRentls is onboarding verified travel fleet partners
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                    We are currently onboarding top travel agencies and commercial fleet operators for cars, tempo travellers, and tourist coaches in {locationState.cityName || 'all cities'}. Be among the first fleet partners to list your vehicles!
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 justify-center pt-2">
                  <Link
                    href="/dashboard/kyc"
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition flex items-center gap-1.5 shadow-sm"
                  >
                    <span>Become a Fleet Partner</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                  <button
                    onClick={() => setIsLocationModalOpen(true)}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition"
                  >
                    Explore Cities
                  </button>
                </div>
              </>
            ) : emptyStateReason === 'NO_CITY_INVENTORY' ? (
              (() => {
                const isAlreadyHyderabad = (locationState.cityName || '').toLowerCase() === 'hyderabad';
                const hasNoCity = !locationState.cityName;
                return (
                  <>
                    <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center mx-auto">
                      <MapPin className="w-7 h-7" />
                    </div>
                    <div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        No active listings in {locationState.cityName || 'All Cities'} yet
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                        {isAlreadyHyderabad || hasNoCity
                          ? 'No active vehicles are listed here yet. Browse all cities or list your own fleet.'
                          : `We don't have active rental vehicles listed in ${locationState.cityName} right now. Browse all cities or try another location.`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2.5 justify-center pt-2">
                      <button
                        type="button"
                        onClick={() => handleSelectCity('')}
                        className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition cursor-pointer"
                      >
                        Browse All Cities
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsLocationModalOpen(true)}
                        className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition cursor-pointer"
                      >
                        Change Location
                      </button>
                    </div>
                  </>
                );
              })()
            ) : emptyStateReason === 'NO_RADIUS_MATCHES' ? (
              <>
                <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center mx-auto">
                  <Compass className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    No items found within {radiusKm} km
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                    No rentals were found within your {radiusKm} km GPS radius. Expand your radius to view items across {locationState.cityName || 'all cities'}.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 justify-center pt-2">
                  <button
                    onClick={() => setRadiusKm(0)}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition"
                  >
                    Show Entire City
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center mx-auto">
                  <Package className="w-7 h-7" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    No rentals match your filters
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
                    {rentalMode
                      ? `No car listings found offering ${rentalMode === 'WITH_DRIVER' ? 'Chauffeur / With Driver service' : 'Self-Drive'} in ${locationState.cityName || 'all cities'}. Try switching driving options or clearing filters.`
                      : 'Try adjusting your search keywords or resetting your active filters to see all available inventory.'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5 justify-center pt-2">
                  {rentalMode && (
                    <button
                      onClick={() => {
                        setRentalMode('');
                        updateUrl({ rentalMode: '' });
                      }}
                      className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition"
                    >
                      Show All Driving Options
                    </button>
                  )}
                  {submitted && !rentalMode && (
                    <button
                      onClick={clearSearch}
                      className="px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition"
                    >
                      Clear Search Query
                    </button>
                  )}
                  <button
                    onClick={clearFilters}
                    className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                  >
                    Reset All Filters
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          /* Listings Grid */
          <div
            data-testid="search-results-grid"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6"
          >
            {rankedListings.map(listing => (
              <SearchListingCard
                key={listing.id}
                listing={listing}
                locationState={locationState}
                isAvailable={listing.is_available !== false}
                activeRentalMode={rentalMode}
              />
            ))}
          </div>
        )}
      </div>

      {/* Location Modal */}
      <LocationSelectorModal
        isOpen={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        locationState={locationState}
        onSelectCity={handleSelectCity}
        onDetectGps={handleDetectGps}
      />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh flex flex-col items-center justify-center p-8 bg-slate-50">
          <RotateCcw className="w-8 h-8 text-indigo-600 animate-spin mb-2" />
          <p className="text-sm font-semibold text-slate-600">Loading rental search...</p>
        </div>
      }
    >
      <SearchPageContent />
    </Suspense>
  );
}
