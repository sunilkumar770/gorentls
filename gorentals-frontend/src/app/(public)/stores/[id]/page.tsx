'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams } from 'next/navigation';
import { MapPin, ShieldCheck, Package, Loader2, ArrowLeft, Star, CheckCircle2 } from 'lucide-react';
import { getListingsByOwner } from '@/services/listings';
import type { Listing } from '@/types';
import { formatCurrency } from '@/lib/utils';

/** Derive store profile from the owner's listings */
function deriveStoreProfile(listings: Listing[], ownerId: string) {
  const ownerListings = listings.filter(l => l.owner_id === ownerId);
  if (ownerListings.length === 0) return null;

  const first = ownerListings[0];
  return {
    id:         ownerId,
    name:       first.stores?.store_name ?? 'Verified Owner',
    city:       first.stores?.store_city ?? first.city ?? 'Unknown',
    categories: [...new Set(ownerListings.map(l => l.category).filter(Boolean))] as string[],
    listings:   ownerListings,
  };
}

export default function StoreDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [allListings, setAllListings] = useState<Listing[]>([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    getListingsByOwner(id)
      .then(data => setAllListings(data))
      .catch(() => setError('Failed to load store data.'))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-subtle flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 text-indigo-600 animate-spin" />
        <p className="text-muted font-medium">Loading store...</p>
      </div>
    );
  }

  const store = id ? deriveStoreProfile(allListings, id) : null;

  if (error || !store) {
    return (
      <div className="min-h-screen bg-subtle flex flex-col items-center justify-center p-4 text-center">
        <div className="w-20 h-20 bg-indigo-50 rounded-3xl flex items-center justify-center mb-6">
          <Package className="w-10 h-10 text-indigo-400" strokeWidth={1.5} />
        </div>
        <h1 className="text-2xl font-bold text-text mb-2">Store Not Found</h1>
        <p className="text-muted max-w-md mb-8">
          {error ?? "This owner doesn't have any published listings yet."}
        </p>
        <Link
          href="/stores"
          className="px-8 py-3 bg-indigo-600 text-white rounded-2xl font-bold transition-transform hover:scale-105 active:scale-95"
        >
          Browse All Stores
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-subtle pb-24">
      {/* Breadcrumb */}
      <div className="bg-card px-4 py-3 border-b border-slate-100">
        <div className="max-w-7xl mx-auto flex items-center gap-2 text-sm text-faint">
          <Link href="/" className="hover:text-indigo-600 transition-colors">Home</Link>
          <span>/</span>
          <Link href="/stores" className="hover:text-indigo-600 transition-colors">Stores</Link>
          <span>/</span>
          <span className="text-text font-medium truncate max-w-[200px]">{store.name}</span>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Back button */}
        <Link
          href="/stores"
          className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-indigo-600 transition-colors mb-8 group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          All Stores
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">

          {/* ── Left: Store hero + listings ─── */}
          <div className="lg:col-span-2 space-y-8">

            {/* Store Hero Card */}
            <div className="bg-card rounded-3xl p-8 shadow-sm">
              <div className="flex flex-col sm:flex-row items-start gap-6">
                <div className="w-20 h-20 bg-indigo-600 rounded-2xl flex items-center justify-center text-white font-black text-3xl flex-shrink-0 shadow-lg shadow-indigo-100">
                  {store.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3 mb-2">
                    <h1 className="text-3xl font-bold text-text">{store.name}</h1>
                    <span className="flex items-center gap-1.5 px-3 py-1 bg-green-50 text-green-700 text-xs font-bold rounded-full">
                      <ShieldCheck className="w-3.5 h-3.5" />KYC Verified
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-muted text-sm mb-4">
                    <MapPin className="w-4 h-4 text-indigo-400" />
                    <span>{store.city}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {store.categories.map(cat => (
                      <span key={cat} className="px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-semibold rounded-full">
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex gap-6">
                  <div className="text-center">
                    <p className="text-2xl font-black text-text">{store.listings.length}</p>
                    <p className="text-xs text-faint font-medium">Listings</p>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-0.5">
                      <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                      <p className="text-2xl font-black text-text">4.8</p>
                    </div>
                    <p className="text-xs text-faint font-medium">Rating</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Listings Grid */}
            <div>
              <h2 className="text-xl font-bold text-text mb-1">
                Listed by {store.name}
              </h2>
              <p className="text-muted text-sm mb-5">
                {store.listings.length} item{store.listings.length !== 1 ? 's' : ''} available
              </p>

              {store.listings.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-24 bg-card rounded-3xl text-center">
                  <Package className="w-10 h-10 text-slate-300 mb-4" strokeWidth={1} />
                  <h3 className="text-lg font-bold text-text mb-2">No listings yet</h3>
                  <p className="text-muted">This owner hasn&apos;t published any listings yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  {store.listings.map(listing => {
                    const images = listing.listing_images?.map(i => i.image_url) ?? [];
                    const thumb  = images[0];
                    return (
                      <Link
                        key={listing.id}
                        href={`/listings/${listing.id}`}
                        className="group bg-card rounded-3xl overflow-hidden hover:shadow-[0_20px_40px_rgb(0,0,0,0.08)] transition-all duration-300 hover:-translate-y-0.5"
                      >
                        {/* Thumbnail */}
                        <div className="relative aspect-video bg-slate-100 overflow-hidden">
                          {thumb ? (
                            <Image
                              src={thumb}
                              alt={listing.title}
                              fill
                              className="object-cover group-hover:scale-105 transition-transform duration-500"
                              sizes="(max-width: 640px) 100vw, 50vw"
                            />
                          ) : (
                            <div className="flex items-center justify-center h-full text-slate-300">
                              <Package className="w-12 h-12" strokeWidth={1} />
                            </div>
                          )}
                          {listing.category && (
                            <span className="absolute top-3 left-3 px-2.5 py-1 bg-white/90 backdrop-blur-sm text-indigo-700 text-[10px] font-bold rounded-lg uppercase tracking-widest">
                              {listing.category}
                            </span>
                          )}
                        </div>
                        {/* Content */}
                        <div className="p-5">
                          <h3 className="font-bold text-text text-sm leading-tight line-clamp-2 mb-3 group-hover:text-indigo-600 transition-colors">
                            {listing.title}
                          </h3>
                          {listing.city && (
                            <div className="flex items-center gap-1 text-xs text-muted mb-3">
                              <MapPin className="w-3 h-3" />{listing.city}
                            </div>
                          )}
                          <div className="flex items-baseline gap-1">
                            <span className="text-xl font-black text-text">
                              {formatCurrency(listing.price_per_day)}
                            </span>
                            <span className="text-xs font-bold text-muted">/day</span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* ── Right: Sidebar ─────────────────── */}
          <div className="lg:col-span-1">
            <div className="sticky top-24 space-y-6">

              {/* Verification card */}
              <div className="bg-card rounded-3xl p-7 shadow-sm">
                <h3 className="font-bold text-text mb-5">Verification Status</h3>
                <div className="space-y-3">
                  {['KYC Identity Verified', 'Email Verified', 'Phone Verified', 'Payment Method Verified'].map(v => (
                    <div key={v} className="flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-indigo-600 flex-shrink-0" />
                      <span className="text-sm font-medium text-text">{v}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick stats */}
              <div className="bg-card rounded-3xl p-7 shadow-sm">
                <h3 className="font-bold text-text mb-4">Quick Stats</h3>
                <div className="space-y-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted">Active listings</span>
                    <span className="font-semibold text-text">{store.listings.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted">Avg rating</span>
                    <span className="font-semibold text-text">4.8 ★</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted">Location</span>
                    <span className="font-semibold text-text">{store.city}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-muted">Categories</span>
                    <span className="font-semibold text-text">{store.categories.length}</span>
                  </div>
                </div>
              </div>

              <Link
                href="/search"
                className="flex items-center justify-center gap-2 w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-sm font-bold transition-colors"
              >
                <Package className="w-4 h-4" />
                Browse All Listings
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
