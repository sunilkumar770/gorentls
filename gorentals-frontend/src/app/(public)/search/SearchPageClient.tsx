'use client';

import { useState, useEffect, Suspense, useMemo, useCallback, useRef } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Search as SearchIcon,
  SlidersHorizontal,
  X,
  Camera,
  Wrench,
  Tent,
  Star,
  MapPin,
  ChevronDown,
  Heart,
  CheckCircle,
  Map,
  ArrowLeft,
  Bike,
  Package,
  Navigation,
  Sparkles,
  Compass,
  Building,
  RotateCcw,
  Check,
  LocateFixed,
  AlertCircle
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { CATEGORIES, CITIES } from '@/constants';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/utils';
import { getListings } from '@/services/listings';
import { Listing } from '@/types';
import { MobileSheet } from '@/components/layout/MobileSheet';
import { WishlistButton } from '@/components/listing/WishlistButton';

// ── Indian Major Metro Quick Chips & Coordinates ──────────────────────────
const POPULAR_INDIAN_CITIES = [
  { name: 'Hyderabad', state: 'Telangana', lat: 17.3850, lng: 78.4867, areas: ['Hitec City', 'Gachibowli', 'Jubilee Hills', 'Kondapur', 'Banjara Hills', 'Secunderabad'] },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, areas: ['Koramangala', 'Indiranagar', 'HSR Layout', 'Whitefield', 'Electronic City'] },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.0760, lng: 72.8777, areas: ['Bandra', 'Andheri West', 'Juhu', 'Powai', 'Lower Parel'] },
  { name: 'Delhi NCR', state: 'Delhi', lat: 28.6139, lng: 77.2090, areas: ['Connaught Place', 'Gurugram Cyber Hub', 'Noida Sec 18', 'South Ext'] },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, areas: ['T. Nagar', 'Velachery', 'Adyar', 'Anna Nagar'] },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, areas: ['Viman Nagar', 'Koregaon Park', 'Baner', 'Kothrud'] },
];

const RADIUS_OPTIONS = [
  { value: 5, label: 'Within 5 km' },
  { value: 10, label: 'Within 10 km' },
  { value: 25, label: 'Within 25 km' },
  { value: 50, label: 'Within 50 km' },
  { value: 0, label: 'Entire City' },
];

const SORT_OPTIONS = [
  { value: 'best_match', label: '✨ Best Match Near You' },
  { value: 'distance_asc', label: '📍 Nearest First' },
  { value: 'rating', label: '⭐ Top Rated' },
  { value: 'price_asc', label: '₹ Price: Low to High' },
  { value: 'price_desc', label: '₹ Price: High to Low' },
  { value: 'newest', label: '🔥 Newest First' },
];

// ── Haversine Distance Helper (km) ──────────────────────────────────────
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

// ── Blended Ranking Engine ────────────────────────────────────────────────
interface RankableListing extends Listing {
  calculatedDistanceKm?: number;
  rankTag?: string;
  blendedScore?: number;
}

function calculateBlendedScore(
  listing: Listing,
  query: string,
  userLat: number | null,
  userLng: number | null,
  maxRadiusKm: number
): { score: number; distanceKm?: number; rankTag?: string } {
  let distanceKm: number | undefined;

  if (userLat != null && userLng != null && listing.latitude != null && listing.longitude != null) {
    distanceKm = haversineDistanceKm(userLat, userLng, listing.latitude, listing.longitude);
  }

  // 1. Proximity Score (0.0 to 1.0)
  let proximityScore = 0.5;
  if (distanceKm != null) {
    const effectiveRadius = maxRadiusKm > 0 ? maxRadiusKm : 30;
    proximityScore = Math.max(0, 1 - distanceKm / effectiveRadius);
  }

  // 2. Rating Score (0.0 to 1.0)
  const rating =
    listing.rating_count && listing.rating_count > 0 && listing.total_ratings
      ? listing.total_ratings / listing.rating_count
      : 4.2;
  const reviewVol = Math.min(1.0, (listing.rating_count || 1) / 8);
  const ratingScore = (rating / 5.0) * (0.7 + 0.3 * reviewVol);

  // 3. Price Fit Score (0.0 to 1.0)
  const price = listing.price_per_day || 1000;
  const priceScore = Math.max(0.2, 1 - Math.min(1, price / 12000));

  // 4. Trust & Verification Score
  const isVerified =
    listing.is_address_verified || listing.stores?.verification_status === 'APPROVED';
  const trustScore = isVerified ? 1.0 : 0.7;

  // 5. Query Relevance Score
  let relevanceScore = 1.0;
  if (query && query.trim()) {
    const q = query.toLowerCase();
    const titleMatch = listing.title.toLowerCase().includes(q);
    const descMatch = listing.description?.toLowerCase().includes(q);
    const catMatch = listing.category?.toLowerCase().includes(q);
    relevanceScore = titleMatch ? 1.0 : descMatch ? 0.75 : catMatch ? 0.85 : 0.3;
  }

  // Weighted Blended Formula
  const score =
    relevanceScore * 0.35 +
    proximityScore * 0.25 +
    ratingScore * 0.20 +
    trustScore * 0.10 +
    priceScore * 0.10;

  // Visual Rank Tag Assignment
  let rankTag: string | undefined;
  if (distanceKm != null && distanceKm <= 3.5 && score > 0.7) {
    rankTag = 'Best Match Near You';
  } else if (rating >= 4.7 && (listing.rating_count || 0) >= 3) {
    rankTag = 'Top Rated Nearby';
  } else if (price < 1200 && rating >= 4.2) {
    rankTag = 'Great Value Near You';
  } else if (isVerified) {
    rankTag = 'Verified Partner';
  }

  return { score, distanceKm, rankTag };
}

// ── Location State Interface ──────────────────────────────────────────────
interface UserLocationState {
  label: string;
  city: string;
  locality?: string;
  lat: number | null;
  lng: number | null;
  isGps: boolean;
}

// ── Search Listing Card Component ─────────────────────────────────────────
function SearchListingCard({
  listing,
  isAvailable = true,
  userLocation,
}: {
  listing: RankableListing;
  isAvailable?: boolean;
  userLocation: UserLocationState;
}) {
  const image = listing.listing_images?.[0]?.image_url || '/placeholder-listing.jpg';
  const ownerName = listing.stores?.store_name || listing.owner?.fullName || 'Verified Owner';
  const city = listing.locality || listing.city || listing.stores?.store_city || 'Hyderabad';
  const isVerified = listing.is_address_verified || listing.stores?.verification_status === 'APPROVED';

  return (
    <Link
      href={`/listings/${listing.id}`}
      className={cn(
        'block group transition-all duration-200',
        !isAvailable && 'opacity-65 grayscale-[15%]'
      )}
    >
      <article className="flex flex-col gap-2.5 cursor-pointer relative bg-white dark:bg-slate-900 rounded-2xl p-2.5 border border-slate-200/80 dark:border-slate-800 shadow-sm hover:shadow-md hover:border-indigo-200 transition">
        {/* Product Image Container */}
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

          {/* Top Left: Visual Rank Tag / Availability Badge */}
          <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 z-10 items-start">
            {!isAvailable ? (
              <span className="bg-rose-600 text-white rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider shadow-md">
                Booked / Unavailable
              </span>
            ) : listing.rankTag ? (
              <span className="bg-indigo-600/95 backdrop-blur text-white rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide shadow-md flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-amber-300" />
                {listing.rankTag}
              </span>
            ) : null}
          </div>

          {/* Bottom Left: Distance Badge (When Coords Exist) */}
          {listing.calculatedDistanceKm != null ? (
            <div className="absolute bottom-2.5 left-2.5 bg-slate-900/85 backdrop-blur text-white rounded-full px-2.5 py-1 text-[11px] font-semibold flex items-center gap-1 shadow-sm border border-white/20">
              <Navigation className="w-3 h-3 text-emerald-400 fill-emerald-400" />
              <span>{listing.calculatedDistanceKm} km away</span>
            </div>
          ) : (
            isVerified && (
              <div className="absolute bottom-2.5 left-2.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur rounded-full px-2.5 py-1 flex items-center gap-1 shadow-sm border border-slate-200/50">
                <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                <span className="text-[11px] font-semibold text-slate-900 dark:text-white">
                  Verified Owner
                </span>
              </div>
            )
          )}
        </div>

        {/* Card Content & Details */}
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
                <span className="text-[10px] text-slate-500">({listing.rating_count})</span>
              </div>
            ) : listing.created_at &&
              Date.now() - new Date(listing.created_at).getTime() < 30 * 24 * 60 * 60 * 1000 ? (
              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 text-[10px] font-bold rounded uppercase tracking-wider shrink-0">
                New
              </span>
            ) : null}
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1">
            <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
            <span>{city}</span>
            {ownerName && <span className="text-slate-400">· {ownerName}</span>}
          </p>

          <div className="mt-1 flex items-baseline justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-baseline gap-1">
              <span className="text-base font-bold text-slate-900 dark:text-white">
                ₹{listing.price_per_day.toLocaleString('en-IN')}
              </span>
              <span className="text-xs text-slate-500">/day</span>
            </div>
            {listing.category && (
              <span className="text-[11px] font-medium text-slate-500 capitalize bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                {listing.category}
              </span>
            )}
          </div>
        </div>
      </article>
    </Link>
  );
}

// ── Desktop Location Popover & Mobile Bottom Sheet ────────────────────────
function LocationSelectorModal({
  isOpen,
  onClose,
  currentLocation,
  onSelectLocation,
  onDetectGps,
  isDetectingGps,
}: {
  isOpen: boolean;
  onClose: () => void;
  currentLocation: UserLocationState;
  onSelectLocation: (city: string, locality?: string, lat?: number, lng?: number) => void;
  onDetectGps: () => void;
  isDetectingGps: boolean;
}) {
  const [searchInput, setSearchInput] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (isOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-sm p-0 sm:p-4 animate-in fade-in duration-150">
      <div
        ref={modalRef}
        className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xl space-y-5 border border-slate-200 dark:border-slate-800 max-h-[85vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">Choose your location</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Discover nearby cars, bikes, cameras & gear available around you.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Use My Current Location GPS CTA */}
        <button
          onClick={() => {
            onDetectGps();
            onClose();
          }}
          disabled={isDetectingGps}
          className="w-full flex items-center justify-between p-4 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition group text-left"
        >
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0 shadow-sm">
              {isDetectingGps ? (
                <RotateCcw className="w-5 h-5 animate-spin" />
              ) : (
                <Navigation className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-sm font-bold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                Use My Current Location
                {currentLocation.isGps && (
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
                    Active ✓
                  </span>
                )}
              </p>
              <p className="text-xs text-indigo-700/80 dark:text-indigo-300 mt-0.5">
                Enable GPS for building-level distance precision & exact pickup.
              </p>
            </div>
          </div>
          <LocateFixed className="w-4 h-4 text-indigo-600 group-hover:scale-110 transition shrink-0 ml-2" />
        </button>

        {/* Manual City / Locality Search Input */}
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

        {/* Popular Indian Cities Chips */}
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5">
            Popular Cities in India
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {filteredCities.map(city => {
              const isSelected = currentLocation.city.toLowerCase() === city.name.toLowerCase();
              return (
                <button
                  key={city.name}
                  onClick={() => {
                    onSelectLocation(city.name, city.areas[0], city.lat, city.lng);
                    onClose();
                  }}
                  className={cn(
                    'flex flex-col items-start p-3 rounded-xl border text-left transition',
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/60 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200'
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-sm font-bold">{city.name}</span>
                    {isSelected && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                  </div>
                  <span className="text-[11px] text-slate-400 truncate w-full mt-0.5">
                    {city.areas.slice(0, 2).join(', ')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Recent / All Cities List */}
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
            All Supported Cities
          </p>
          <div className="flex flex-wrap gap-1.5">
            {CITIES.map(c => (
              <button
                key={c}
                onClick={() => {
                  onSelectLocation(c);
                  onClose();
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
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

// ── Main Search Page Content Component ─────────────────────────────────────
function SearchPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Search & Filter State
  const [query, setQuery] = useState(searchParams.get('q') ?? '');
  const [submitted, setSubmitted] = useState(searchParams.get('q') ?? '');
  const [category, setCategory] = useState(searchParams.get('category') ?? '');
  const [sort, setSort] = useState<string>(searchParams.get('sort') || 'best_match');
  const [priceMax, setPriceMax] = useState(10000);
  const [radiusKm, setRadiusKm] = useState<number>(25);

  // Modal / Drawer state for location selection
  const [isLocationModalOpen, setIsLocationModalOpen] = useState(false);
  const [isDetectingGps, setIsDetectingGps] = useState(false);

  // User Location State
  const [userLocation, setUserLocation] = useState<UserLocationState>({
    label: searchParams.get('city') || 'Hyderabad',
    city: searchParams.get('city') || 'Hyderabad',
    locality: 'Hitec City',
    lat: 17.4401,
    lng: 78.3489,
    isGps: false,
  });

  // Real-time Date availability state
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [blockedDates, setBlockedDates] = useState<
    { listing_id: string; start_date: string; end_date: string; reason: string }[]
  >([]);

  // Sync Search Parameters
  useEffect(() => {
    setQuery(searchParams.get('q') ?? '');
    setSubmitted(searchParams.get('q') ?? '');
    setCategory(searchParams.get('category') ?? '');
    const p = searchParams.get('price');
    if (p) setPriceMax(Number(p));
    const c = searchParams.get('city');
    if (c) {
      setUserLocation(prev => ({
        ...prev,
        label: c,
        city: c,
        isGps: false,
      }));
    }
  }, [searchParams]);

  // GPS Auto Detection Trigger
  const handleDetectGps = useCallback(() => {
    if (!navigator.geolocation) {
      alert('Geolocation is not supported by your browser.');
      return;
    }

    setIsDetectingGps(true);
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
            setUserLocation({
              label: json.data.locality || json.data.city || 'Current Location',
              city: json.data.city || 'Hyderabad',
              locality: json.data.locality || '',
              lat: latitude,
              lng: longitude,
              isGps: true,
            });
          } else {
            setUserLocation({
              label: 'Current Location',
              city: 'Hyderabad',
              lat: latitude,
              lng: longitude,
              isGps: true,
            });
          }
        } catch {
          setUserLocation({
            label: 'Current Location',
            city: 'Hyderabad',
            lat: latitude,
            lng: longitude,
            isGps: true,
          });
        } finally {
          setIsDetectingGps(false);
        }
      },
      error => {
        setIsDetectingGps(false);
        console.warn('GPS detection error:', error.message);
        alert('Could not access current location. Please select a city manually.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
    );
  }, []);

  const handleSelectCityLocation = (
    cityName: string,
    localityName?: string,
    lat?: number,
    lng?: number
  ) => {
    setUserLocation({
      label: localityName ? `${localityName}, ${cityName}` : cityName,
      city: cityName,
      locality: localityName || '',
      lat: lat ?? null,
      lng: lng ?? null,
      isGps: false,
    });
  };

  // Fetch Listings API Call
  useEffect(() => {
    const fetchListings = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getListings({
          category,
          max_price: priceMax,
          city: userLocation.isGps ? undefined : userLocation.city,
        });

        let filtered = data;
        if (submitted) {
          filtered = data.filter(
            l =>
              l.title.toLowerCase().includes(submitted.toLowerCase()) ||
              l.description?.toLowerCase().includes(submitted.toLowerCase())
          );
        }

        const dates: any[] = [];
        filtered.forEach(l => {
          if (l.blocked_dates) {
            l.blocked_dates.forEach((d: any) => {
              dates.push({
                listing_id: l.id,
                start_date: d.start_date,
                end_date: d.end_date,
                reason: d.reason,
              });
            });
          }
        });
        setBlockedDates(dates);
        setListings(filtered);
      } catch (err) {
        setError('Failed to load listings. Please try again.');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    fetchListings();
  }, [category, submitted, priceMax, userLocation.city, userLocation.isGps]);

  // Page Title Update
  useEffect(() => {
    const parts: string[] = [];
    if (submitted) parts.push(`"${submitted}"`);
    if (category) parts.push(category.charAt(0).toUpperCase() + category.slice(1));
    if (userLocation.label) parts.push(userLocation.label);
    document.title =
      parts.length > 0
        ? `${parts.join(' · ')} | GoRentls Search`
        : 'Find Rentals Near You | GoRentls';
  }, [submitted, category, userLocation.label]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(query);
  };

  const clearSearch = () => {
    setQuery('');
    setSubmitted('');
  };

  const clearFilters = () => {
    setPriceMax(10000);
    setCategory('');
    setStartDate('');
    setEndDate('');
    setRadiusKm(25);
  };

  const activeFilterCount = [
    priceMax < 10000,
    category !== '',
    !!(startDate && endDate),
    radiusKm !== 25,
  ].filter(Boolean).length;

  const isListingAvailable = useCallback(
    (listingId: string, startStr: string, endStr: string) => {
      if (!startStr || !endStr) return true;
      return !blockedDates.some(block => {
        if (block.listing_id !== listingId) return false;
        return block.start_date <= endStr && block.end_date >= startStr;
      });
    },
    [blockedDates]
  );

  // Blended Ranking Computation
  const rankedListings = useMemo(() => {
    const scoredListings: RankableListing[] = listings.map(listing => {
      const { score, distanceKm, rankTag } = calculateBlendedScore(
        listing,
        submitted,
        userLocation.lat,
        userLocation.lng,
        radiusKm
      );
      return {
        ...listing,
        blendedScore: score,
        calculatedDistanceKm: distanceKm,
        rankTag,
      };
    });

    // Distance Radius Filtering if radiusKm > 0 and user coordinates exist
    let result = scoredListings;
    if (radiusKm > 0 && userLocation.lat != null && userLocation.lng != null) {
      const radiusFiltered = result.filter(
        l => l.calculatedDistanceKm == null || l.calculatedDistanceKm <= radiusKm
      );
      if (radiusFiltered.length > 0) {
        result = radiusFiltered;
      }
    }

    // Availability sorting secondary filter
    if (startDate && endDate) {
      result = [...result].sort((a, b) => {
        const aAvail = a.is_available && isListingAvailable(a.id, startDate, endDate);
        const bAvail = b.is_available && isListingAvailable(b.id, startDate, endDate);
        if (aAvail && !bAvail) return -1;
        if (!aAvail && bAvail) return 1;
        return 0;
      });
    }

    // Primary Sorting Engine
    return [...result].sort((a, b) => {
      if (sort === 'best_match') {
        return (b.blendedScore || 0) - (a.blendedScore || 0);
      }
if (sort === 'distance_asc') {
        if (a.calculatedDistanceKm != null && b.calculatedDistanceKm != null) {
          return a.calculatedDistanceKm - b.calculatedDistanceKm;
        }
        if (a.calculatedDistanceKm != null) return -1;
        if (b.calculatedDistanceKm != null) return 1;
        return 0;
      }
      if (sort === 'price_asc') return a.price_per_day - b.price_per_day;
      if (sort === 'price_desc') return b.price_per_day - a.price_per_day;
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
  }, [listings, submitted, userLocation, radiusKm, sort]);

  return (
    <main className="min-h-screen bg-slate-50/60 dark:bg-slate-950 pb-20">
      {/* ── TOP SEARCH & LOCATION NAVIGATION HEADER ────────────────────── */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200/80 dark:border-slate-800 shadow-xs transition-all">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3.5 space-y-3">
          {/* DESKTOP SEARCH & LOCATION ROW */}
          <div className="hidden md:flex items-center gap-3">
            {/* Search Input Bar */}
            <form onSubmit={handleSearchSubmit} className="flex-1 relative">
              <SearchIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search cars, bikes, cameras, party gear..."
                className="w-full h-11 pl-10 pr-10 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-600 focus:bg-white dark:focus:bg-slate-900 transition"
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

            {/* Desktop Location Selector Pill */}
            <button
              type="button"
              onClick={() => setIsLocationModalOpen(true)}
              className="h-11 px-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700/60 text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2 transition shrink-0 shadow-2xs group"
            >
              <div className="p-1 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-600 shrink-0">
                <MapPin className="w-3.5 h-3.5" />
              </div>
              <div className="flex flex-col items-start text-left leading-tight">
                <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                  Location
                </span>
                <span className="text-xs font-bold truncate max-w-[140px]">
                  {userLocation.label}
                </span>
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 group-hover:translate-y-0.5 transition" />
            </button>

            {/* Quick GPS Detect Button */}
            <button
              type="button"
              onClick={handleDetectGps}
              disabled={isDetectingGps}
              title="Use current GPS location"
              className="h-11 px-3.5 rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-100 transition shrink-0"
            >
              {isDetectingGps ? (
                <RotateCcw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Navigation className="w-3.5 h-3.5 text-indigo-600 fill-indigo-600" />
              )}
              <span>GPS</span>
            </button>
          </div>

          {/* MOBILE SEARCH & LOCATION LAYOUT */}
          <div className="flex md:hidden flex-col gap-2.5">
            {/* Search Input */}
            <form onSubmit={handleSearchSubmit} className="relative w-full">
              <SearchIcon className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search cars, bikes, cameras..."
                className="w-full h-10 pl-10 pr-9 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-indigo-600"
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

            {/* Horizontal Location Bar on Mobile */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsLocationModalOpen(true)}
                className="flex-1 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white flex items-center justify-between truncate"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">{userLocation.label}</span>
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={handleDetectGps}
                disabled={isDetectingGps}
                className="h-9 px-3 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1 shrink-0 shadow-xs"
              >
                {isDetectingGps ? (
                  <RotateCcw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Navigation className="w-3.5 h-3.5 fill-white" />
                )}
                <span>Near Me</span>
              </button>
            </div>
          </div>

          {/* CATEGORY FILTER CHIPS ROW */}
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
            <button
              onClick={() => setCategory('')}
              className={cn(
                'px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition border',
                category === ''
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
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
                  onClick={() => setCategory(isActive ? '' : c.value)}
                  className={cn(
                    'px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition flex items-center gap-1.5 border',
                    isActive
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
                  )}
                >
                  <span>{c.icon}</span>
                  <span>{c.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* ── MAIN CONTENT CONTAINER ────────────────────────────────────── */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5">
        {/* SUB-HEADER: Active Location Summary, Radius & Sort Options */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
              <span>Explore Rentals</span>
              <span className="text-sm font-normal text-slate-500">
                ({rankedListings.length} {rankedListings.length === 1 ? 'item' : 'items'})
              </span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-indigo-600" />
              <span>
                Showing results near{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {userLocation.label}
                </strong>
              </span>
              {userLocation.isGps && (
                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full">
                  GPS High Precision
                </span>
              )}
            </p>
          </div>

          {/* Filter Controls: Radius Slider & Sort Dropdown */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Distance Radius Filter */}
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

            {/* Sort Engine Selector */}
            <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-1.5 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
              <span className="text-slate-500 font-medium mr-1">Sort:</span>
              <select
                value={sort}
                onChange={e => setSort(e.target.value)}
                className="bg-transparent text-slate-900 dark:text-white font-semibold outline-none cursor-pointer"
              >
                {SORT_OPTIONS.map(s => (
                  <option key={s.value} value={s.value} className="bg-white dark:bg-slate-900">
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Clear All Filters Button */}
            {activeFilterCount > 0 && (
              <button
                onClick={clearFilters}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 px-2 py-1"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* ── LISTINGS GRID & STATES ─────────────────────────────────── */}
        {loading ? (
          /* SKELETON LOADING GRID */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="bg-white dark:bg-slate-900 rounded-2xl p-3 border border-slate-200/80 dark:border-slate-800 space-y-3 animate-pulse"
              >
                <div className="w-full aspect-[4/3] bg-slate-200 dark:bg-slate-800 rounded-xl" />
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-3/4" />
                <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-1/2" />
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-1/3 pt-2" />
              </div>
            ))}
          </div>
        ) : error ? (
          /* ERROR STATE */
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
          /* OPTIMISTIC EMPTY STATE */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 sm:p-12 text-center border border-slate-200 dark:border-slate-800 shadow-sm max-w-xl mx-auto space-y-4 my-8">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 flex items-center justify-center mx-auto">
              <MapPin className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                No items found within {radiusKm > 0 ? `${radiusKm} km` : 'your area'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                We couldn't find active rentals matching your filters around {userLocation.label}.
                Try expanding your search radius or switching to a nearby metro city.
              </p>
            </div>

            <div className="flex flex-wrap gap-2.5 justify-center pt-2">
              {radiusKm > 0 && (
                <button
                  onClick={() => setRadiusKm(50)}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition"
                >
                  Expand Radius to 50 km
                </button>
              )}
              <button
                onClick={() => setIsLocationModalOpen(true)}
                className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 transition"
              >
                Switch City
              </button>
              <button
                onClick={clearFilters}
                className="px-4 py-2 text-xs font-bold text-indigo-600 hover:text-indigo-700"
              >
                Clear Filters
              </button>
            </div>
          </div>
        ) : (
          /* LISTINGS PRODUCT GRID */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {rankedListings.map(listing => (
              <SearchListingCard
                key={listing.id}
                listing={listing}
                userLocation={userLocation}
                isAvailable={listing.is_available !== false}
              />
            ))}
          </div>
        )}
      </div>

      {/* ── LOCATION SELECTION MODAL / BOTTOM SHEET ───────────────────── */}
      <LocationSelectorModal
        isOpen={isLocationModalOpen}
        onClose={() => setIsLocationModalOpen(false)}
        currentLocation={userLocation}
        onSelectLocation={handleSelectCityLocation}
        onDetectGps={handleDetectGps}
        isDetectingGps={isDetectingGps}
      />
    </main>
  );
}

export default function SearchPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex flex-col items-center justify-center p-8 bg-slate-50">
          <RotateCcw className="w-8 h-8 text-indigo-600 animate-spin mb-2" />
          <p className="text-sm font-semibold text-slate-600">Loading rental search...</p>
        </div>
      }
    >
      <SearchPageContent />
    </Suspense>
  );
}
