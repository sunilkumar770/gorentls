// src/app/(public)/search/page.tsx
'use client';

import { useState, useEffect, useRef, Suspense, useMemo } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Search as SearchIcon, SlidersHorizontal, X, Camera, Gamepad2,
  Wrench, Tent, Music, Package, Laptop, Car, Plane, Smartphone, Star,
  MapPin, ChevronDown, Heart, Shield, CheckCircle, Map, ArrowLeft, Bike,
} from 'lucide-react';
import { CATEGORIES } from '@/constants';
import Image from 'next/image';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/utils';
import { getListings } from '@/services/listings';
import { Listing } from '@/types';
import Link from 'next/link';
import { MobileSheet } from '@/components/layout/MobileSheet';
import { supabase } from '@/lib/supabase';
import { SheetClose } from '@/components/ui/sheet';

const SORT_OPTIONS = [
  { value: 'newest',     label: 'Newest' },
  { value: 'price_asc',  label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'rating',     label: 'Top Rated' },
];
const CONDITIONS = ['New', 'Like New', 'Good', 'Fair'] as const;
const ICON_MAP: Record<string, React.ElementType> = {
  cars: Car,
  bikes: Bike,
  cameras: Camera,
  events: Tent,
};

const CATEGORY_EMOJIS: Record<string, string> = {
  cars: '🚗',
  bikes: '🚲',
  cameras: '📷',
  events: '🎉',
};

// ── Search Listing Card (Stitch Design) ────────────────────────────
function SearchListingCard({ listing, isAvailable = true }: { listing: Listing; isAvailable?: boolean }) {
  const image = listing.listing_images?.[0]?.image_url || '/placeholder-listing.jpg';
  const ownerName = listing.stores?.store_name || listing.owner?.fullName || 'Owner';
  const city = listing.stores?.store_city || 'India';
  const [saved, setSaved] = useState(false);

  return (
    <Link href={`/listings/${listing.id}`} className={cn("block group transition-all", !isAvailable && "opacity-65 grayscale-[15%]")}>
      <article className="flex flex-col gap-2 cursor-pointer relative">
        {/* Image */}
        <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-[#e5eeff] border border-[#E2E8F0]">
          <Image
            src={image}
            alt={listing.title}
            fill
            className="object-cover group-hover:scale-105 transition-transform duration-300"
            sizes="(max-width:768px) 100vw, (max-width:1200px) 50vw, 33vw"
          />
          {/* Favorite button */}
          <button
            aria-label="Save"
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); setSaved(!saved); }}
            className="absolute top-3 right-3 p-2 rounded-full bg-white/80 backdrop-blur text-[#464555] hover:text-red-500 transition-colors shadow-sm z-10"
          >
            <Heart className={cn('w-4 h-4', saved && 'fill-red-500 text-red-500')} />
          </button>
          
          {/* Availability Status Badge */}
          {!isAvailable ? (
            <div className="absolute top-3 left-3 bg-orange-500 text-white rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider shadow-md z-10">
              Booked / Unavailable
            </div>
          ) : (
            /* Trust Badge */
            <div className="absolute bottom-3 left-3 bg-white/90 backdrop-blur rounded-full px-2 py-1 flex items-center gap-1 shadow-sm border border-[#E2E8F0]/50">
              <CheckCircle className="w-3.5 h-3.5 text-[#F59E0B]" fill="currentColor" />
              <span className="text-xs font-semibold text-[#0b1c30]">Verified</span>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex flex-col gap-0.5 mt-1">
          <div className="flex justify-between items-start">
            <h3 className="text-sm font-semibold text-[#0b1c30] truncate pr-3 group-hover:text-[#4f46e5] transition-colors">
              {listing.title}
            </h3>
            <div className="flex items-center gap-1 shrink-0">
              <Star className="w-3.5 h-3.5 text-[#0b1c30]" fill="currentColor" />
              <span className="text-xs font-medium text-[#0b1c30]">4.9</span>
            </div>
          </div>
          <p className="text-sm text-[#464555] truncate flex items-center gap-1">
            <MapPin className="w-3 h-3 shrink-0" />
            {city}
          </p>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-base font-semibold text-[#0b1c30]">₹{listing.price_per_day.toLocaleString()}</span>
            <span className="text-sm text-[#464555]">/day</span>
          </div>
        </div>
      </article>
    </Link>
  );
}

// ── Main Search Content ────────────────────────────────────────────
function SearchPageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query,     setQuery]     = useState(searchParams.get('q') ?? '');
  const [submitted, setSubmitted] = useState(searchParams.get('q') ?? '');
  const [category,  setCategory]  = useState(searchParams.get('category') ?? '');
  const [sort,      setSort]      = useState<'newest' | 'price_asc' | 'price_desc' | 'rating'>('newest');
  const [priceMax,  setPriceMax]  = useState(10000);
  const [condition, setCondition] = useState('');

  // Real-time date states
  const [startDate, setStartDate] = useState('');
  const [endDate,   setEndDate]   = useState('');

  // Fetch blocked dates for listings to compute availability
  const [blockedDates, setBlockedDates] = useState<{ listing_id: string; start_date: string; end_date: string; reason: string }[]>([]);

  useEffect(() => {
    setQuery(searchParams.get('q') ?? '');
    setSubmitted(searchParams.get('q') ?? '');
    setCategory(searchParams.get('category') ?? '');
    const p = searchParams.get('price');
    if (p) setPriceMax(Number(p));
  }, [searchParams]);

  useEffect(() => {
    const fetchListings = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getListings({
          category,
          max_price: priceMax,
          sort,
        });

        let filtered = data;
        if (submitted) {
          filtered = data.filter(l =>
            l.title.toLowerCase().includes(submitted.toLowerCase()) ||
            l.description?.toLowerCase().includes(submitted.toLowerCase())
          );
        }
        if (condition) {
          filtered = filtered.filter(l => l.condition === condition);
        }

        // Parallel/Concurrent fetch of blocked dates inside the same load cycle to prevent waterfalls and layout flickering!
        if (filtered.length > 0) {
          const { data: blockedData, error: blockedError } = await supabase
            .from('blocked_dates')
            .select('listing_id, start_date, end_date, reason')
            .in('listing_id', filtered.map(l => l.id));
          if (blockedError) {
            console.error('Failed to fetch blocked dates for listings:', blockedError);
          } else {
            setBlockedDates(blockedData || []);
          }
        } else {
          setBlockedDates([]);
        }

        setListings(filtered);
      } catch (err) {
        setError('Failed to load listings. Please try again.');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };

    fetchListings();
  }, [category, submitted, priceMax, condition, sort]);

  useEffect(() => {
    const parts: string[] = [];
    if (submitted) parts.push(`"${submitted}"`);
    if (category) parts.push(category.charAt(0).toUpperCase() + category.slice(1));
    document.title = parts.length > 0 ? `${parts.join(' · ')} | Browse | GoRentals` : 'Browse Gear | GoRentals';
  }, [submitted, category]);

  const handleSearch = (e: React.FormEvent) => { e.preventDefault(); setSubmitted(query); };
  const clearSearch = () => { setQuery(''); setSubmitted(''); };
  
  const clearFilters = () => {
    setPriceMax(10000);
    setCondition('');
    setStartDate('');
    setEndDate('');
  };

  const activeFilterCount = [
    priceMax < 10000,
    condition !== '',
    !!(startDate && endDate)
  ].filter(Boolean).length;

  const getLocalDateString = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const isListingAvailable = (listingId: string, startStr: string, endStr: string) => {
    if (!startStr || !endStr) return true;
    return !blockedDates.some(block => {
      if (block.listing_id !== listingId) return false;
      return block.start_date <= endStr && block.end_date >= startStr;
    });
  };

  const sortedListings = useMemo(() => {
    if (!startDate || !endDate) return listings;
    return [...listings].sort((a, b) => {
      const aAvail = a.is_available && isListingAvailable(a.id, startDate, endDate);
      const bAvail = b.is_available && isListingAvailable(b.id, startDate, endDate);
      if (aAvail && !bAvail) return -1;
      if (!aAvail && bAvail) return 1;
      return 0;
    });
  }, [listings, blockedDates, startDate, endDate]);

  return (
    <div className="min-h-screen bg-[#f8f9ff] pb-24">

      {/* ── Sticky Top Bar ──────────────────────────────────────── */}
      <div className="sticky top-0 z-40 bg-[#f8f9ff]/90 backdrop-blur-md border-b border-[#E2E8F0] shadow-sm">
        {/* Header Row */}
        <div className="w-full px-4 md:px-6 max-w-7xl mx-auto h-16 flex items-center gap-3">
          <button
            onClick={() => router.back()}
            aria-label="Back"
            className="text-[#464555] hover:bg-[#e5eeff] transition-colors p-2 rounded-full flex items-center justify-center -ml-1 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Search bar — Stitch style pill */}
          <form onSubmit={handleSearch} className="flex-1 flex items-center gap-2">
            <div className="flex-1 relative">
              <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777587]" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search cameras, laptops, drones..."
                className="w-full bg-white border border-[#E2E8F0] shadow-sm rounded-full py-2.5 pl-10 pr-4 text-sm text-[#0b1c30] placeholder:text-[#777587] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10 transition-all"
              />
              {query && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#777587] hover:text-[#464555]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>

          {/* Filters button */}
          <MobileSheet
            trigger={
              <button
                aria-label="Filters"
                className={cn(
                  'text-[#464555] hover:bg-[#e5eeff] transition-colors p-2 rounded-full border border-[#E2E8F0] flex items-center justify-center shrink-0',
                  activeFilterCount > 0 && 'bg-[#4f46e5] text-white border-[#4f46e5]'
                )}
              >
                <SlidersHorizontal className="w-5 h-5" />
                {activeFilterCount > 0 && (
                  <span className="ml-1 text-xs font-bold">{activeFilterCount}</span>
                )}
              </button>
            }
            title="Filters"
          >
            <div className="space-y-6 mb-8 mt-2">
              {/* Date range filter */}
              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#0b1c30]">Filter by Dates</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-[#777587] uppercase tracking-wider">Start Date</label>
                    <input
                      type="date"
                      value={startDate}
                      min={getLocalDateString()}
                      onChange={e => setStartDate(e.target.value)}
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-2 text-xs text-[#0b1c30] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-[#777587] uppercase tracking-wider">End Date</label>
                    <input
                      type="date"
                      value={endDate}
                      min={startDate || getLocalDateString()}
                      onChange={e => setEndDate(e.target.value)}
                      className="w-full bg-white border border-[#E2E8F0] rounded-xl px-3 py-2 text-xs text-[#0b1c30] focus:outline-none focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/10"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#0b1c30]">Max price / day</p>
                <input
                  type="range" min={0} max={10000} step={100} value={priceMax}
                  onChange={e => setPriceMax(Number(e.target.value))}
                  className="w-full accent-[#4f46e5]"
                />
                <div className="flex justify-between">
                  <span className="text-xs font-semibold text-[#464555]">₹0</span>
                  <span className="text-xs font-semibold text-[#464555]">₹{priceMax.toLocaleString()}</span>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[#0b1c30]">Condition</p>
                <div className="grid grid-cols-2 gap-2">
                  {CONDITIONS.map(c => (
                    <button
                      key={c}
                      onClick={() => setCondition(condition === c ? '' : c)}
                      className={cn(
                        'py-2.5 px-4 rounded-full text-sm font-semibold transition-all',
                        condition === c
                          ? 'bg-[#4f46e5] text-white shadow-sm'
                          : 'bg-[#e5eeff] text-[#464555] hover:bg-[#dce9ff]'
                      )}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={clearFilters}
                className="flex-1 py-3 rounded-full border border-[#E2E8F0] text-sm font-semibold text-[#464555] hover:bg-[#eff4ff] transition-colors"
              >
                Clear all
              </button>
              <SheetClose asChild>
                <button
                  className="flex-1 py-3 rounded-full bg-[#3525cd] text-white text-sm font-semibold hover:bg-[#4f46e5] transition-colors"
                >
                  Close & View
                </button>
              </SheetClose>
            </div>
          </MobileSheet>
        </div>

        {/* Category Filter Chips Row */}
        <div className="w-full overflow-x-auto scrollbar-hide px-4 md:px-6 max-w-7xl mx-auto py-3">
          <div className="flex gap-2 min-w-max">
            {/* All */}
            <button
              onClick={() => setCategory('')}
              className={cn(
                'px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 border',
                !category
                  ? 'bg-[#3525cd] text-white border-[#3525cd]'
                  : 'bg-white text-[#464555] border-[#E2E8F0] hover:border-[#c7c4d8]'
              )}
            >
              All
            </button>
            {CATEGORIES.map(c => {
              const Icon = ICON_MAP[c.value] ?? Package;
              const emoji = CATEGORY_EMOJIS[c.value];
              return (
                <button
                  key={c.value}
                  onClick={() => setCategory(c.value === category ? '' : c.value)}
                  className={cn(
                    'px-4 py-2 rounded-full text-sm font-medium transition-all flex items-center gap-1.5 border',
                    category === c.value
                      ? 'bg-[#3525cd] text-white border-[#3525cd]'
                      : 'bg-white text-[#464555] border-[#E2E8F0] hover:border-[#c7c4d8]'
                  )}
                >
                  {emoji ? <span>{emoji}</span> : <Icon className="w-4 h-4" strokeWidth={1.5} />}
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Main Content ─────────────────────────────────────────── */}
      <main className="w-full px-4 md:px-6 max-w-7xl mx-auto py-4">

        {/* Sort + Count Row */}
        <div className="flex items-center justify-between py-4">
          <p className="text-sm text-[#464555] font-medium">
            {loading ? '...' : `${listings.length} items found`}
          </p>
          <div className="relative">
            <select
              value={sort}
              onChange={e => setSort(e.target.value as typeof sort)}
              className="appearance-none bg-white border border-[#E2E8F0] rounded-full pl-4 pr-8 py-2 text-sm font-medium text-[#0b1c30] focus:outline-none focus:border-[#4f46e5] cursor-pointer"
            >
              {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#464555] pointer-events-none" />
          </div>
        </div>

        {/* Listings Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="animate-pulse">
                <div className="aspect-[4/3] rounded-xl bg-[#e5eeff] mb-2" />
                <div className="h-4 rounded bg-[#e5eeff] mb-1 w-3/4" />
                <div className="h-3 rounded bg-[#eff4ff] w-1/2" />
              </div>
            ))}
          </div>
        ) : error ? (
          <EmptyState
            icon={<X className="w-10 h-10 text-red-500" />}
            title="Something went wrong"
            description={error}
            action={
              <button
                onClick={() => window.location.reload()}
                className="px-6 py-3 bg-[#3525cd] text-white rounded-full text-sm font-semibold"
              >
                Try again
              </button>
            }
          />
        ) : listings.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {sortedListings.map(item => {
              const isAvailable = item.is_available && isListingAvailable(item.id, startDate, endDate);
              return (
                <SearchListingCard
                  key={item.id}
                  listing={item}
                  isAvailable={isAvailable}
                />
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<SearchIcon className="w-10 h-10 text-[#777587]" />}
            title="No listings found"
            description="Try adjusting your filters or search terms to find what you are looking for."
            action={
              <button
                onClick={() => { clearSearch(); clearFilters(); setCategory(''); }}
                className="px-6 py-3 border border-[#E2E8F0] text-[#3525cd] rounded-full text-sm font-semibold hover:bg-[#eff4ff] transition-colors"
              >
                Clear all filters
              </button>
            }
          />
        )}
      </main>

      {/* ── Floating Map FAB ─────────────────────────────────────── */}
      <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 md:bottom-8">
        <button className="bg-[#213145] text-white hover:bg-[#213145]/90 px-5 py-3 rounded-full flex items-center gap-2 shadow-[0_8px_30px_rgba(0,0,0,0.15)] transition-transform active:scale-95 duration-150">
          <span className="text-sm font-medium tracking-wide">Map</span>
          <Map className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#f8f9ff] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-[#e5eeff] border-t-[#4f46e5] animate-spin" />
      </div>
    }>
      <SearchPageContent />
    </Suspense>
  );
}
