// src/app/(public)/search/page.tsx
'use client';

import { useState, useEffect, Suspense, useMemo, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Search as SearchIcon, SlidersHorizontal, X, Camera,
  Wrench, Tent, Star, MapPin, ChevronDown, Heart, CheckCircle, Map, ArrowLeft, Bike, Package
} from 'lucide-react';
import { CATEGORIES } from '@/constants';
import Image from 'next/image';
import { EmptyState } from '@/components/ui/EmptyState';
import { cn } from '@/lib/utils';
import { getListings } from '@/services/listings';
import { Listing } from '@/types';
import Link from 'next/link';
import { MobileSheet } from '@/components/layout/MobileSheet';
import { SheetClose } from '@/components/ui/sheet';

const SORT_OPTIONS = [
  { value: 'newest',     label: 'Newest' },
  { value: 'price_asc',  label: 'Price: Low to High' },
  { value: 'price_desc', label: 'Price: High to Low' },
  { value: 'rating',     label: 'Top Rated' },
];



const ICON_MAP: Record<string, React.ElementType> = {
  cars: CarIcon,
  bikes: Bike,
  cameras: Camera,
  events: Tent,
};

function CarIcon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" {...props}>
      <rect x="1" y="3" width="15" height="13" />
      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
      <circle cx="5.5" cy="18.5" r="2.5" />
      <circle cx="18.5" cy="18.5" r="2.5" />
    </svg>
  );
}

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
  const city = listing.stores?.store_city || 'Hyderabad';
  const [saved, setSaved] = useState(false);

  return (
    <Link href={`/listings/${listing.id}`} className={cn("block group transition-all", !isAvailable && "opacity-65 grayscale-[15%]")}>
      <article className="flex flex-col gap-2 cursor-pointer relative">
        {/* Image */}
        <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-[var(--surface-raised)] border border-[var(--border-subtle)]">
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
            className="absolute top-3 right-3 p-2 rounded-full bg-[var(--surface-base)]/80 backdrop-blur text-[var(--text-secondary)] hover:text-red-500 transition-colors shadow-sm z-10"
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
            <div className="absolute bottom-3 left-3 bg-[var(--surface-base)]/90 backdrop-blur rounded-full px-2 py-1 flex items-center gap-1 shadow-sm border border-[var(--border-subtle)]/50">
              <CheckCircle className="w-3.5 h-3.5 text-[#F59E0B]" fill="currentColor" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">Verified</span>
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex flex-col gap-0.5 mt-1">
          <div className="flex justify-between items-start">
            <h3 className="text-sm font-semibold text-[var(--text-primary)] truncate pr-3 group-hover:text-indigo-500 dark:group-hover:text-indigo-400 transition-colors">
              {listing.title}
            </h3>
            {listing.rating_count && listing.rating_count > 0 && listing.total_ratings ? (
              <div className="flex items-center gap-1 shrink-0">
                <Star className="w-3.5 h-3.5 text-[var(--trust-gold)] fill-[var(--trust-gold)]" />
                <span className="text-xs font-bold text-[var(--text-primary)]">
                  {(listing.total_ratings / listing.rating_count).toFixed(1)}
                </span>
                <span className="text-[10px] text-[var(--text-secondary)]">
                  ({listing.rating_count})
                </span>
              </div>
            ) : listing.created_at && (Date.now() - new Date(listing.created_at).getTime()) < 30 * 24 * 60 * 60 * 1000 ? (
              <span className="px-2 py-0.5 bg-indigo-50 dark:bg-indigo-950/20 text-indigo-600 dark:text-indigo-400 text-[10px] font-bold rounded uppercase tracking-wider shrink-0">
                New
              </span>
            ) : null}
          </div>
          <p className="text-sm text-[var(--text-secondary)] truncate flex items-center gap-1">
            <MapPin className="w-3 h-3 shrink-0" />
            {city}
          </p>
          <div className="mt-1 flex items-baseline gap-1">
            <span className="text-base font-semibold text-[var(--text-primary)]">₹{listing.price_per_day.toLocaleString()}</span>
            <span className="text-sm text-[var(--text-secondary)]">/day</span>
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

        // Pre-loaded blocked dates from unified server-side nested payload (0 network calls)
        const dates: any[] = [];
        filtered.forEach(l => {
          if (l.blocked_dates) {
            l.blocked_dates.forEach((d: any) => {
              dates.push({
                listing_id: l.id,
                start_date: d.start_date,
                end_date: d.end_date,
                reason: d.reason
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
  }, [category, submitted, priceMax, sort]);

  useEffect(() => {
    const parts: string[] = [];
    if (submitted) parts.push(`"${submitted}"`);
    if (category) parts.push(category.charAt(0).toUpperCase() + category.slice(1));
    document.title = parts.length > 0 ? `${parts.join(' · ')} | Browse | GoRentls` : 'Browse Gear | GoRentls';
  }, [submitted, category]);

  const handleSearch = (e: React.FormEvent) => { e.preventDefault(); setSubmitted(query); };
  const clearSearch = () => { setQuery(''); setSubmitted(''); };
  
  const clearFilters = () => {
    setPriceMax(10000);
    setCategory('');
    setStartDate('');
    setEndDate('');
  };

  const activeFilterCount = [
    priceMax < 10000,
    category !== '',
    !!(startDate && endDate)
  ].filter(Boolean).length;

  const getLocalDateString = () => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const isListingAvailable = useCallback((listingId: string, startStr: string, endStr: string) => {
    if (!startStr || !endStr) return true;
    return !blockedDates.some(block => {
      if (block.listing_id !== listingId) return false;
      return block.start_date <= endStr && block.end_date >= startStr;
    });
  }, [blockedDates]);

  const sortedListings = useMemo(() => {
    if (!startDate || !endDate) return listings;
    return [...listings].sort((a, b) => {
      const aAvail = a.is_available && isListingAvailable(a.id, startDate, endDate);
      const bAvail = b.is_available && isListingAvailable(b.id, startDate, endDate);
      if (aAvail && !bAvail) return -1;
      if (!aAvail && bAvail) return 1;
      return 0;
    });
  }, [listings, isListingAvailable, startDate, endDate]);

  return (
    <div className="min-h-screen bg-[var(--surface-base)] text-[var(--text-primary)] pb-24">

      {/* ── Sticky Top Bar ──────────────────────────────────────── */}
      <div className="sticky top-0 z-40 bg-[var(--surface-base)]/90 backdrop-blur-md border-b border-[var(--border-subtle)] shadow-sm">
        {/* Header Row */}
        <div className="w-full px-4 md:px-6 max-w-7xl mx-auto h-16 flex items-center gap-3">
          
          {/* Back Control Button: Formatted for explicit 44x44px mobile touch zones */}
          <button
            onClick={() => router.back()}
            aria-label="Return to previous location history view"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          {/* Search bar — Stitch style pill */}
          <form onSubmit={handleSearch} className="flex-1 flex items-center gap-2">
            <div className="flex-1 relative">
              <SearchIcon className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-tertiary)] pointer-events-none" />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search cameras, laptops, drones..."
                className="h-11 w-full bg-[var(--surface-subtle)] border border-[var(--border-default)] shadow-sm rounded-xl pl-11 pr-10 text-sm text-[var(--text-primary)] placeholder-[var(--text-tertiary)] focus:outline-none focus:border-indigo-500 focus:bg-[var(--surface-lowest)] focus:ring-2 focus:ring-indigo-500/20 dark:bg-[var(--surface-subtle)] transition-all"
              />
              {query && (
                <button
                  type="button"
                  onClick={clearSearch}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </form>

          {/* Filters button: Hardened to 44x44px target bounds */}
          <MobileSheet
            trigger={
              <button
                aria-label="Filters"
                className={cn(
                  'flex h-11 w-11 md:w-auto md:px-4 md:gap-2 shrink-0 items-center justify-center rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400',
                  activeFilterCount > 0 && 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-500 hover:text-white'
                )}
              >
                <SlidersHorizontal className="w-5 h-5" />
                <span className="hidden md:inline text-xs font-bold uppercase tracking-wider">Filters</span>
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
                <p className="text-sm font-semibold text-[var(--text-primary)]">Filter by Dates</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider">Start Date</label>
                    <input
                      type="date"
                      value={startDate}
                      min={getLocalDateString()}
                      onChange={e => setStartDate(e.target.value)}
                      className="w-full bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:bg-[var(--surface-raised)]"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-[var(--text-tertiary)] uppercase tracking-wider">End Date</label>
                    <input
                      type="date"
                      value={endDate}
                      min={startDate || getLocalDateString()}
                      onChange={e => setEndDate(e.target.value)}
                      className="w-full bg-[var(--surface-subtle)] border border-[var(--border-default)] rounded-xl px-3 py-2 text-xs text-[var(--text-primary)] focus:outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:bg-[var(--surface-raised)]"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[var(--text-primary)]">Max price / day</p>
                <input
                  type="range" min={0} max={10000} step={100} value={priceMax}
                  onChange={e => setPriceMax(Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
                <div className="flex justify-between">
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">₹0</span>
                  <span className="text-xs font-semibold text-[var(--text-secondary)]">₹{priceMax.toLocaleString()}</span>
                </div>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-semibold text-[var(--text-primary)]">Categories</p>
                <div className="grid grid-cols-2 gap-2">
                  {CATEGORIES.map(c => (
                    <button
                      key={c.value}
                      onClick={() => setCategory(category === c.value ? '' : c.value)}
                      className={cn(
                        'py-2.5 px-4 rounded-full text-sm font-semibold transition-all flex items-center justify-center gap-1.5',
                        category === c.value
                          ? 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-500'
                          : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] hover:bg-[var(--surface-raised)]'
                      )}
                    >
                      <span>{CATEGORY_EMOJIS[c.value]}</span>
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex gap-3">
              <button
                onClick={clearFilters}
                className="flex-1 py-3 rounded-full border border-[var(--border-default)] text-sm font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] transition-colors"
              >
                Clear all
              </button>
              <SheetClose asChild>
                <button
                  className="flex-1 py-3 rounded-full bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-500 transition-colors"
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
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-[var(--surface-lowest)] text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)] dark:bg-[var(--surface-raised)]'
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
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-[var(--surface-lowest)] text-[var(--text-secondary)] border-[var(--border-default)] hover:border-[var(--border-strong)] dark:bg-[var(--surface-raised)]'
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
          <p className="text-sm text-[var(--text-secondary)] font-medium">
            {loading ? '...' : `${listings.length} items found`}
          </p>
          <div className="relative">
            <select
              value={sort}
              onChange={e => setSort(e.target.value as typeof sort)}
              className="appearance-none bg-[var(--surface-lowest)] border border-[var(--border-default)] rounded-full pl-4 pr-8 py-2 text-sm font-medium text-[var(--text-primary)] focus:outline-none focus:border-indigo-500 dark:bg-[var(--surface-raised)] cursor-pointer"
            >
              {SORT_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)] pointer-events-none" />
          </div>
        </div>

        {/* Listings Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {[1, 2, 3, 4, 5, 6].map(i => (
              <div key={i} className="animate-pulse">
                <div className="aspect-[4/3] rounded-xl bg-[var(--surface-raised)] mb-2" />
                <div className="h-4 rounded bg-[var(--surface-raised)] mb-1 w-3/4" />
                <div className="h-3 rounded bg-[var(--surface-subtle)] w-1/2" />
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
                className="px-6 py-3 bg-indigo-600 text-white rounded-full text-sm font-semibold hover:bg-indigo-500"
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
            icon={<SearchIcon className="w-10 h-10 text-[var(--text-tertiary)]" />}
            title="No listings found"
            description="Try adjusting your filters or search terms to find what you are looking for."
            action={
              <button
                onClick={() => { clearSearch(); clearFilters(); setCategory(''); }}
                className="px-6 py-3 border border-[var(--border-default)] text-indigo-600 dark:text-indigo-400 rounded-full text-sm font-semibold hover:bg-[var(--surface-subtle)] transition-colors"
              >
                Clear all filters
              </button>
            }
          />
        )}
      </main>

      {/* ── Floating Map FAB ─────────────────────────────────────── */}
      {/* TODO: Map view not yet implemented */}
      {false && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 md:bottom-8">
          <button className="bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200 px-5 py-3 rounded-full flex items-center gap-2 shadow-[0_8px_30px_rgba(0,0,0,0.15)] transition-transform active:scale-95 duration-150">
            <span className="text-sm font-medium tracking-wide">Map</span>
            <Map className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[var(--surface-base)] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-4 border-[var(--surface-raised)] border-t-indigo-600 animate-spin" />
      </div>
    }>
      <SearchPageContent />
    </Suspense>
  );
}
