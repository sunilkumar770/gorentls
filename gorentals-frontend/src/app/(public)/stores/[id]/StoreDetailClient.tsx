'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams } from 'next/navigation';
import { MapPin, ShieldCheck, Package, Loader2, ArrowLeft, Star, CheckCircle2 } from 'lucide-react';
import { getListingsByOwner } from '@/services/listings';
import type { Listing } from '@/types';
import { formatCurrency } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { getOwnerReviews, getOwnerTrustScore } from '@/services/reviews';
import { trackEvent } from '@/lib/analytics';

/** Derive store profile from the owner's listings or fallback storeSummary (supports approved 0-listing stores) */
function deriveStoreProfile(listings: Listing[], ownerId: string, storeSummary?: any) {
  const ownerListings = listings.filter(l => l.owner_id === ownerId);
  if (ownerListings.length === 0) {
    if (!storeSummary) return null;
    return {
      id: ownerId,
      name: storeSummary.store_name || 'GoRentls Partner Store',
      city: storeSummary.city || 'Hyderabad',
      categories: [] as string[],
      listings: [] as Listing[],
    };
  }

  const first = ownerListings[0];
  return {
    id:         ownerId,
    name:       storeSummary?.store_name || first.stores?.store_name || 'Verified Owner',
    city:       storeSummary?.city || first.stores?.store_city || first.city || 'Unknown',
    categories: [...new Set(ownerListings.map(l => l.category).filter(Boolean))] as string[],
    listings:   ownerListings,
  };
}

export default function StoreDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [allListings, setAllListings] = useState<Listing[]>([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState<string | null>(null);
  const [trustScore, setTrustScore]   = useState<any>(null);
  const [ownerReviews, setOwnerReviews] = useState<any[]>([]);
  const [ownerVerifications, setOwnerVerifications] = useState<{
    kycVerified: boolean;
    emailVerified: boolean;
    phoneVerified: boolean;
    paymentVerified: boolean;
  }>({
    kycVerified: false,
    emailVerified: false,
    phoneVerified: false,
    paymentVerified: false,
  });

  const getVerificationLevelLabel = (level: string | undefined | null) => {
    switch (level) {
      case 'LEVEL_1': return 'Level 1 Verified';
      case 'LEVEL_2': return 'Level 2 Verified';
      case 'LEVEL_3': return 'Level 3 Verified';
      case 'SUPER_OWNER': return 'Super Owner';
      default: return 'Level 1 Verified';
    }
  };

  const [resolvedId, setResolvedId] = useState<string | null>(null);
  const [storeSummaryData, setStoreSummaryData] = useState<any>(null);

  useEffect(() => {
    if (!id) return;

    const resolveAndLoad = async () => {
      setLoading(true);
      try {
        const IS_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        let uuid = id;

        // Public-safe SECURITY DEFINER store summary (works for anon & unrelated renters)
        const { data: summaryRows } = await supabase.rpc('get_public_store_summary', {
          p_identifier: id,
        });
        const storeSummary = Array.isArray(summaryRows) ? summaryRows[0] : summaryRows;

        if (!IS_UUID.test(id)) {
          if (storeSummary?.owner_user_id) {
            uuid = String(storeSummary.owner_user_id);
          } else {
            // Authenticated fallback if RPC unavailable
            const { data: usersData, error: usersErr } = await supabase
              .from('users')
              .select('id, full_name');
            if (usersErr || !usersData) {
              throw new Error('Failed to resolve store profile');
            }
            const matched = usersData.find(u => {
              const slug = (u.full_name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
              return slug === id.toLowerCase();
            });
            if (matched) {
              uuid = matched.id;
            } else {
              throw new Error('Store owner slug not found');
            }
          }
        }

        setResolvedId(uuid);
        setStoreSummaryData(storeSummary || null);

        // Fetch listings
        const listings = await getListingsByOwner(uuid);
        setAllListings(listings);
        const profile = deriveStoreProfile(listings, uuid, storeSummary);
        trackEvent('store_view', {
          store_id: uuid,
          store_name: storeSummary?.store_name || profile?.name || 'Verified Owner',
          city: storeSummary?.city || profile?.city || 'Unknown',
        });

        // Load reputation data
        const [scoreData, reviewsData] = await Promise.all([
          getOwnerTrustScore(uuid),
          getOwnerReviews(uuid)
        ]);
        setTrustScore(scoreData);
        setOwnerReviews(reviewsData.filter(r => r.moderationStatus === 'APPROVED'));

        if (storeSummary) {
          setOwnerVerifications({
            kycVerified: Boolean(storeSummary.kyc_verified),
            emailVerified: Boolean(storeSummary.email_verified),
            phoneVerified: Boolean(storeSummary.phone_verified),
            paymentVerified: Boolean(storeSummary.payment_verified),
          });
        } else {
          const { data: storeDirectory } = await supabase
            .from('v_public_store_directory')
            .select('onboarding_status, payment_status')
            .eq('owner_user_id', uuid)
            .maybeSingle();

          setOwnerVerifications({
            kycVerified: storeDirectory?.onboarding_status === 'APPROVED',
            emailVerified: false,
            phoneVerified: false,
            paymentVerified: storeDirectory?.payment_status === 'PAYMENT_ENABLED' || storeDirectory?.payment_status === 'PILOT_ENABLED',
          });
        }

      } catch (err) {
        console.error('[StoreDetail] Error loading store:', err);
        setError('Failed to load store data.');
      } finally {
        setLoading(false);
      }
    };

    resolveAndLoad();
  }, [id]);

  useEffect(() => {
    if (!resolvedId) return;

    const loadReputationData = async () => {
      try {
        const [scoreData, reviewsData] = await Promise.all([
          getOwnerTrustScore(resolvedId),
          getOwnerReviews(resolvedId)
        ]);
        setTrustScore(scoreData);
        setOwnerReviews(reviewsData.filter(r => r.moderationStatus === 'APPROVED'));
      } catch (err) {
        console.warn('[StoreDetail] Error loading reputation data:', err);
      }
    };

    const scoreChannel = supabase
      .channel(`owner-score-${resolvedId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'trust_scores',
        filter: `user_id=eq.${resolvedId}`
      }, () => {
        loadReputationData();
      })
      .subscribe();

    const reviewChannel = supabase
      .channel(`owner-reviews-${resolvedId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'reviews'
      }, () => {
        loadReputationData();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(scoreChannel);
      supabase.removeChannel(reviewChannel);
    };
  }, [resolvedId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-subtle flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 text-brand-600 animate-spin" />
        <p className="text-text-secondary font-medium">Loading store...</p>
      </div>
    );
  }

  const store = resolvedId ? deriveStoreProfile(allListings, resolvedId, storeSummaryData) : null;

  if (error || !store) {
    return (
      <div className="min-h-screen bg-surface-subtle flex flex-col items-center justify-center p-4 text-center">
        <div className="w-20 h-20 bg-brand-50 rounded-3xl flex items-center justify-center mb-6 border border-brand-200">
          <Package className="w-10 h-10 text-brand-500" strokeWidth={1.5} />
        </div>
        <h1 className="text-2xl font-bold text-text-primary mb-2">Store Not Found</h1>
        <p className="text-text-secondary max-w-md mb-8">
          {error ?? "This owner doesn't have any published listings yet."}
        </p>
        <Link
          href="/stores"
          className="px-8 py-3 bg-brand-600 hover:bg-brand-700 text-white rounded-2xl font-bold transition-transform hover:scale-105 active:scale-95 shadow-md shadow-brand-50"
        >
          Browse All Stores
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-surface-subtle pb-24">
      {/* Breadcrumb */}
      <div className="bg-surface-base px-4 py-3 border-b border-border-subtle">
        <div className="max-w-7xl mx-auto flex items-center gap-2 text-sm text-text-muted">
          <Link href="/" className="hover:text-brand-600 transition-colors">Home</Link>
          <span>/</span>
          <Link href="/stores" className="hover:text-brand-600 transition-colors">Stores</Link>
          <span>/</span>
          <span className="text-text-primary font-semibold truncate max-w-[200px]">{store.name}</span>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {/* Back button */}
        <Link
          href="/stores"
          className="inline-flex items-center gap-2 text-sm font-semibold text-text-secondary hover:text-brand-600 transition-colors mb-8 group"
        >
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
          All Stores
        </Link>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">

          {/* ── Left: Store hero + listings ─── */}
          <div className="lg:col-span-2 space-y-8">

            {/* Store Hero Card */}
            <div className="bg-surface-base border border-border-subtle rounded-3xl p-8 hover:shadow-[0_20px_40px_rgb(0,0,0,0.03)] transition-all">
              <div className="flex flex-col sm:flex-row items-start gap-6">
                <div className="w-20 h-20 bg-brand-600 rounded-2xl flex items-center justify-center text-white font-black text-3xl flex-shrink-0 shadow-md shadow-brand-100">
                  {store.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1">
                  <div className="flex flex-wrap items-center gap-3 mb-2">
                    <h1 className="text-3xl font-bold text-text-primary">{store.name}</h1>
                    {ownerVerifications.kycVerified && (
                      <span className="flex items-center gap-1.5 px-3 py-1 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold rounded-full">
                        <ShieldCheck className="w-3.5 h-3.5" />KYC Verified
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-text-secondary text-sm mb-4">
                    <MapPin className="w-4 h-4 text-brand-500" />
                    <span>{store.city}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {store.categories.map(cat => (
                      <span key={cat} className="px-3 py-1 bg-brand-50 border border-brand-200 text-brand-700 text-xs font-semibold rounded-full">
                        {cat}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="flex gap-6">
                  <div className="text-center">
                    <p className="text-2xl font-black text-text-primary">{store.listings.length}</p>
                    <p className="text-xs text-text-muted font-medium">Listings</p>
                  </div>
                  <div className="text-center">
                    <div className="flex items-center justify-center gap-0.5">
                      {trustScore?.averageRating !== null && trustScore?.averageRating !== undefined ? (
                        <>
                          <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                          <p className="text-2xl font-black text-text-primary">
                            {Number(trustScore.averageRating).toFixed(1)}
                          </p>
                        </>
                      ) : (
                        <p className="text-lg font-black text-text-secondary">New</p>
                      )}
                    </div>
                    <p className="text-xs text-text-muted font-medium">Rating</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Listings Grid */}
            <div>
              <h2 className="text-xl font-bold text-text-primary mb-1">
                Listed by {store.name}
              </h2>
              <p className="text-text-secondary text-sm mb-5">
                {store.listings.length} item{store.listings.length !== 1 ? 's' : ''} available
              </p>

              {store.listings.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-24 bg-surface-base border border-border-subtle rounded-3xl text-center">
                  <Package className="w-10 h-10 text-text-muted mb-4" strokeWidth={1} />
                  <h3 className="text-lg font-bold text-text-primary mb-2">No listings yet</h3>
                  <p className="text-text-secondary">This owner hasn&apos;t published any listings yet.</p>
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
                        className="group bg-surface-base border border-border-subtle rounded-3xl overflow-hidden hover:shadow-[0_20px_40px_rgb(0,0,0,0.05)] transition-all duration-300 hover:-translate-y-0.5 hover:border-brand-300"
                      >
                        {/* Thumbnail */}
                        <div className="relative aspect-video bg-surface-subtle overflow-hidden">
                          {thumb ? (
                            <Image
                              src={thumb}
                              alt={listing.title}
                              fill
                              className="object-cover group-hover:scale-105 transition-transform duration-500"
                              sizes="(max-width: 640px) 100vw, 50vw"
                            />
                          ) : (
                            <div className="flex items-center justify-center h-full text-text-muted">
                              <Package className="w-12 h-12" strokeWidth={1} />
                            </div>
                          )}
                          {listing.category && (
                            <span className="absolute top-3 left-3 px-2.5 py-1 bg-white/90 backdrop-blur-sm text-brand-700 text-[10px] font-bold rounded-lg uppercase tracking-widest border border-brand-100">
                              {listing.category}
                            </span>
                          )}
                        </div>
                        {/* Content */}
                        <div className="p-5">
                          <h3 className="font-bold text-text-primary text-sm leading-tight line-clamp-2 mb-3 group-hover:text-brand-600 transition-colors">
                            {listing.title}
                          </h3>
                          {listing.city && (
                            <div className="flex items-center gap-1 text-xs text-text-secondary mb-3">
                              <MapPin className="w-3 h-3 text-brand-500" />{listing.city}
                            </div>
                          )}
                          <div className="flex items-baseline gap-1">
                            <span className="text-xl font-black text-text-primary">
                              {formatCurrency(listing.price_per_day)}
                            </span>
                            <span className="text-xs font-bold text-text-secondary">/day</span>
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Owner Reviews Section */}
            <div className="bg-surface-base border border-border-subtle rounded-3xl p-8 space-y-6">
              <div>
                <h2 className="text-xl font-bold text-text-primary dark:text-white">Customer Reviews</h2>
                <p className="text-xs text-text-muted dark:text-slate-400 mt-0.5">Feedback from users who rented from this store.</p>
              </div>

              {ownerReviews.length === 0 ? (
                <div className="py-8 text-center text-text-muted dark:text-slate-500 text-sm font-medium">
                  No reviews submitted for this owner yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {ownerReviews.map((rev) => (
                    <div key={rev.id} className="p-5 bg-surface-subtle dark:bg-slate-800/40 rounded-2xl border border-border-subtle/10 dark:border-slate-800/20 space-y-2">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-text-primary dark:text-white text-sm">{rev.reviewerName}</span>
                          <span className="text-[10px] bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 rounded-full font-bold border border-emerald-100 dark:border-emerald-900/10 flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Verified Renter
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`h-3.5 w-3.5 ${
                                star <= rev.rating ? 'fill-trust-gold text-trust-gold' : 'text-border-subtle dark:text-slate-700'
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                      <p className="text-sm font-medium text-text-secondary dark:text-slate-300 leading-relaxed">{rev.reviewText}</p>
                      <span className="block text-[10px] text-text-muted dark:text-slate-500 mt-1">
                        {new Date(rev.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ── Right: Sidebar ─────────────────── */}
          <div className="lg:col-span-1">
            <div className="sticky top-24 space-y-6">

              {/* Verification card */}
              <div className="bg-surface-base border border-border-subtle rounded-3xl p-7 hover:shadow-[0_20px_40px_rgb(0,0,0,0.03)] transition-all">
                <h3 className="font-bold text-text-primary mb-5">Verification Status</h3>
                <div className="space-y-3">
                  {[
                    { label: 'KYC Identity Verified', verified: ownerVerifications.kycVerified },
                    { label: 'Email Verified', verified: ownerVerifications.emailVerified },
                    { label: 'Phone Verified', verified: ownerVerifications.phoneVerified },
                    { label: 'Payment Method Verified', verified: ownerVerifications.paymentVerified },
                  ].map(({ label, verified }) => (
                    <div key={label} className="flex items-center gap-3">
                      {verified ? (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      ) : (
                        <div className="w-5 h-5 rounded-full border-2 border-slate-300 dark:border-slate-600 flex-shrink-0" />
                      )}
                      <span className={`text-sm font-medium ${verified ? 'text-text-primary' : 'text-text-secondary opacity-60'}`}>{label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick stats */}
              <div className="bg-surface-base border border-border-subtle rounded-3xl p-7 hover:shadow-[0_20px_40px_rgb(0,0,0,0.03)] transition-all">
                <h3 className="font-bold text-text-primary mb-4">Trust &amp; Reputation</h3>
                <div className="space-y-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Active listings</span>
                    <span className="font-semibold text-text-primary">{store.listings.length}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Avg rating</span>
                    <span className="font-semibold text-text-primary">
                      {trustScore?.averageRating !== null && trustScore?.averageRating !== undefined
                        ? `${Number(trustScore.averageRating).toFixed(1)} ★`
                        : 'No Reviews Yet'}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Review count</span>
                    <span className="font-semibold text-text-primary">
                      {trustScore?.totalReviews ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Response rate</span>
                    <span className="font-semibold text-text-primary">
                      {trustScore?.responseRate !== null && trustScore?.responseRate !== undefined
                        ? `${Math.round(trustScore.responseRate)}%`
                        : 'New Verified Owner'}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Completion rate</span>
                    <span className="font-semibold text-text-primary">
                      {trustScore?.completionRate !== null && trustScore?.completionRate !== undefined
                        ? `${Math.round(trustScore.completionRate)}%`
                        : 'First Booking Pending'}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Cancellation rate</span>
                    <span className="font-semibold text-text-primary text-rose-600">
                      {trustScore?.cancellationRate !== null && trustScore?.cancellationRate !== undefined
                        ? `${Math.round(trustScore.cancellationRate)}%`
                        : '0%'}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Last booking</span>
                    <span className="font-semibold text-text-primary">
                      {trustScore?.lastBookingDate 
                        ? new Date(trustScore.lastBookingDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
                        : 'Recently Joined'}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Verification level</span>
                    <span className="font-semibold text-brand-600">
                      {getVerificationLevelLabel(trustScore?.verificationLevel)}
                    </span>
                  </div>
                  {trustScore?.reputationScore !== null && trustScore?.reputationScore !== undefined && (
                    <div className="flex justify-between text-sm pt-2 border-t border-border-subtle/50">
                      <span className="text-text-secondary font-semibold">Reputation Score</span>
                      <span className="font-bold text-emerald-600">
                        {Math.round(Number(trustScore.reputationScore))} pts
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm">
                    <span className="text-text-secondary">Location</span>
                    <span className="font-semibold text-text-primary">{store.city}</span>
                  </div>
                </div>
              </div>

              <Link
                href="/search"
                className="flex items-center justify-center gap-2 w-full py-3.5 bg-brand-600 hover:bg-brand-700 text-white rounded-2xl text-sm font-bold transition-all hover:scale-[1.02] active:scale-[0.98] shadow-md shadow-brand-50"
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
