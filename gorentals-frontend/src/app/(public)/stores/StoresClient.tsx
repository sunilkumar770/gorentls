'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { Star, MapPin, Search, ShieldCheck, X, Store, AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { getListings } from '@/services/listings';
import type { Listing } from '@/types';

const AVATAR_COLORS = [
  'bg-[#4F46E5]', 'bg-indigo-700', 'bg-amber-600',
  'bg-rose-600',  'bg-cyan-600',   'bg-violet-600',
];

/** Derive unique store/owner records from a flat list of listings */
function deriveStores(listings: Listing[]) {
  const map = new Map<string, {
    id: string;
    name: string;
    storeSlug: string | null;
    city: string;
    items: number;
    tags: string[];
    kycVerified: boolean;
  }>();

  for (const l of listings) {
    const ownerId = l.owner_id;
    if (!ownerId) continue;
    const isVerified = Boolean(l.owner?.kycVerified || l.owner?.kycStatus === 'APPROVED');
    if (map.has(ownerId)) {
      const s = map.get(ownerId)!;
      s.items += 1;
      s.kycVerified = s.kycVerified || isVerified;
      if (!s.storeSlug && l.stores?.store_slug) s.storeSlug = l.stores.store_slug;
      if (l.category && !s.tags.includes(l.category)) s.tags.push(l.category);
    } else {
      map.set(ownerId, {
        id:    ownerId,
        name:  l.stores?.store_name ?? 'Verified Owner',
        storeSlug: l.stores?.store_slug ?? null,
        city:  l.stores?.store_city ?? l.city ?? 'Unknown',
        items: 1,
        tags:  l.category ? [l.category] : [],
        kycVerified: isVerified,
      });
    }
  }
  return Array.from(map.values());
}

/** 6-Card Responsive Skeleton Grid */
function StoresGridSkeleton() {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 animate-pulse">
      {[...Array(6)].map((_, idx) => (
        <div
          key={idx}
          className="bg-surface-base border border-border-subtle rounded-3xl p-7 flex flex-col space-y-5"
        >
          {/* Avatar + KYC badge skeleton */}
          <div className="flex items-start gap-4">
            <div className="w-16 h-16 bg-surface-raised rounded-2xl shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-5 w-32 bg-surface-raised rounded-lg" />
                <div className="h-4 w-20 bg-surface-raised rounded-full" />
              </div>
              <div className="h-4 w-24 bg-surface-raised rounded" />
            </div>
          </div>

          {/* Category Tags */}
          <div className="flex gap-2">
            <div className="h-6 w-16 bg-surface-raised rounded-xl" />
            <div className="h-6 w-20 bg-surface-raised rounded-xl" />
            <div className="h-6 w-14 bg-surface-raised rounded-xl" />
          </div>

          {/* Stats row */}
          <div className="grid grid-cols-2 gap-3 p-4 bg-surface-subtle border border-border-subtle rounded-2xl">
            <div className="flex flex-col items-center space-y-1">
              <div className="h-5 w-8 bg-surface-raised rounded" />
              <div className="h-3 w-12 bg-surface-raised rounded" />
            </div>
            <div className="flex flex-col items-center space-y-1">
              <div className="h-5 w-12 bg-surface-raised rounded" />
              <div className="h-3 w-10 bg-surface-raised rounded" />
            </div>
          </div>

          {/* Action button */}
          <div className="h-11 w-full bg-surface-raised rounded-2xl mt-auto" />
        </div>
      ))}
    </div>
  );
}

export default function StoresPage() {
  const [search, setSearch]               = useState('');
  const [selectedCity, setSelectedCity]   = useState('All Cities');
  const [listings, setListings]           = useState<Listing[]>([]);
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState<string | null>(null);

  const fetchStoresData = useCallback(async () => {
    setLoading(true);
    setError(null);

    const fetchPromise = getListings({ size: 100 });
    const timeoutPromise = new Promise<Listing[]>((_, reject) =>
      setTimeout(() => {
        reject(new Error('Connection timed out while loading stores.'));
      }, 8000)
    );

    try {
      const data = await Promise.race([fetchPromise, timeoutPromise]);
      setListings(data);
      setError(null);
    } catch (err: any) {
      console.error('[StoresPage] Error fetching listings:', err);
      setError(err?.message || 'Unable to retrieve store listings. Please check your connection.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchStoresData();
  }, [fetchStoresData]);

  const stores = useMemo(() => deriveStores(listings), [listings]);

  /** Unique city list derived from real data */
  const cities = useMemo(() => {
    const set = new Set<string>();
    stores.forEach(s => { if (s.city && s.city !== 'Unknown') set.add(s.city); });
    return ['All Cities', ...Array.from(set).sort()];
  }, [stores]);

  const filtered = stores.filter(s => {
    if (selectedCity !== 'All Cities' && s.city !== selectedCity) return false;
    if (search) {
      const q = search.toLowerCase();
      return s.name.toLowerCase().includes(q) || s.city.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="min-h-screen bg-surface-subtle pb-24">
      {/* Header */}
      <div className="bg-surface-base py-14 px-4 border-b border-border-subtle shadow-sm">
        <div className="max-w-7xl mx-auto">
          <p className="text-xs font-bold text-text-muted uppercase tracking-widest mb-3">Fleet Operators & Agencies</p>
          <h1 className="text-4xl md:text-5xl font-bold text-text-primary tracking-tight mb-3">Verified Fleet Operators</h1>
          <p className="text-text-secondary text-lg mb-8">Explore verified travel agencies, fleet operators, and commercial vehicle providers near you.</p>

          <div className="max-w-xl relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-text-muted" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by operator name or city..."
              className="w-full h-12 pl-12 pr-10 bg-surface-subtle border border-border-subtle rounded-2xl text-text-primary placeholder:text-text-muted text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/30 transition-all"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-secondary"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* City tabs */}
        <div className="flex gap-2 overflow-x-auto pb-3 scrollbar-hide mb-8">
          {cities.map(city => (
            <button
              key={city}
              onClick={() => setSelectedCity(city)}
              className={`flex-shrink-0 px-4 py-2 rounded-2xl text-sm font-semibold transition-all ${
                selectedCity === city
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'bg-surface-base border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-surface-raised'
              }`}
            >
              {city.toUpperCase()}
            </button>
          ))}
        </div>

        {loading ? (
          <StoresGridSkeleton />
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-20 px-4 text-center bg-surface-base border border-border-subtle rounded-3xl p-8 max-w-lg mx-auto shadow-sm">
            <div className="w-16 h-16 bg-red-50 dark:bg-red-950/30 text-red-600 dark:text-red-400 rounded-2xl flex items-center justify-center mb-4">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h3 className="text-xl font-bold text-text-primary mb-2">Unable to Load Fleet Operators</h3>
            <p className="text-text-secondary text-sm mb-6 leading-relaxed">
              {error}
            </p>
            <Button
              onClick={fetchStoresData}
              variant="primary"
              className="rounded-full px-6 font-bold flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              Retry Connection
            </Button>
          </div>
        ) : (
          <>
            <p className="text-sm text-text-muted font-medium mb-6">
              {filtered.length} operator{filtered.length !== 1 ? 's' : ''} found
            </p>

            {filtered.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 px-4 text-center bg-surface-base border border-border-subtle rounded-3xl p-8 max-w-xl mx-auto shadow-sm">
                <div className="w-20 h-20 bg-brand-50 dark:bg-brand-950/40 text-brand-primary dark:text-brand-400 rounded-3xl flex items-center justify-center mb-6">
                  <Store className="w-10 h-10 text-brand-600" strokeWidth={1.5} />
                </div>
                <h3 className="text-2xl font-bold text-text-primary mb-3">
                  {!selectedCity || selectedCity.toLowerCase() === 'all cities'
                    ? 'No verified fleet operators listed yet'
                    : `No verified fleet operators yet in ${selectedCity}`}
                </h3>
                <p className="text-text-secondary text-base max-w-md mb-8 leading-relaxed">
                  {!selectedCity || selectedCity.toLowerCase() === 'all cities'
                    ? 'No verified fleet operators listed yet — check back soon or browse all vehicles'
                    : `No verified fleet operators yet in ${selectedCity} — check back soon or browse all vehicles`}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3 w-full sm:w-auto">
                  <Button asChild variant="primary" size="md" className="rounded-full px-6 font-bold shadow-sm">
                    <Link href="/search">Browse All Vehicles</Link>
                  </Button>
                  {(search || selectedCity !== 'All Cities') && (
                    <Button
                      onClick={() => {
                        setSearch('');
                        setSelectedCity('All Cities');
                      }}
                      variant="outline"
                      size="md"
                      className="rounded-full px-6 font-bold"
                    >
                      Clear Filters
                    </Button>
                  )}
                  <Button asChild variant="secondary" size="md" className="rounded-full px-6 font-bold">
                    <Link href="/owner">List Your Fleet</Link>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                {filtered.map((store, idx) => (
                  <Link
                    key={store.id}
                    href={`/stores/${store.storeSlug || store.id}`}
                    className="bg-surface-base border border-border-subtle rounded-3xl p-7 hover:shadow-[0_20px_40px_rgb(0,0,0,0.05)] transition-all duration-300 hover:-translate-y-0.5 flex flex-col hover:border-brand-300 cursor-pointer"
                  >
                    {/* Avatar + KYC badge */}
                    <div className="flex items-start gap-4 mb-5">
                      <div
                        className={`w-16 h-16 ${AVATAR_COLORS[idx % AVATAR_COLORS.length]} rounded-2xl flex items-center justify-center text-white font-bold text-2xl flex-shrink-0`}
                      >
                        {store.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-bold text-text-primary text-lg">{store.name}</h3>
                          {store.kycVerified && (
                            <span className="flex items-center gap-1 px-2.5 py-0.5 bg-brand-50 border border-brand-200 text-brand-600 text-xs font-bold rounded-full flex-shrink-0">
                              <ShieldCheck className="w-3.5 h-3.5" />KYC Verified
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-sm text-text-secondary mt-1">
                          <MapPin className="w-3.5 h-3.5" />{store.city}
                        </div>
                      </div>
                    </div>

                    {/* Category Tags */}
                    <div className="flex flex-wrap gap-1.5 mb-5">
                      {store.tags.slice(0, 3).map(t => (
                        <span key={t} className="px-2.5 py-1 bg-surface-raised border border-border-subtle text-text-secondary text-xs font-semibold rounded-xl">
                          {t}
                        </span>
                      ))}
                    </div>

                    {/* Stats row */}
                    <div className="grid grid-cols-2 gap-3 mb-6 p-4 bg-surface-subtle border border-border-subtle rounded-2xl">
                      <div className="text-center">
                        <p className="font-bold text-text-primary">{store.items}</p>
                        <p className="text-xs text-text-muted">Listings</p>
                      </div>
                      <div className="text-center">
                        <div className="flex items-center justify-center gap-0.5">
                          <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          <p className="font-bold text-text-primary">Verified</p>
                        </div>
                        <p className="text-xs text-text-muted">Owner</p>
                      </div>
                    </div>

                    <div
                      className="mt-auto w-full py-3 bg-brand-600 hover:bg-brand-700 text-white rounded-2xl text-sm font-bold transition-colors text-center shadow-md shadow-indigo-50"
                    >
                      Visit Store
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
