'use client';

import { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { 
  Star, 
  MapPin, 
  ShieldCheck, 
  ChevronLeft, 
  ChevronRight, 
  Package, 
  Zap, 
  MessageSquare, 
  ArrowLeft, 
  Heart,
  Wallet,
  Clock,
  RotateCcw,
  UserCheck,
  Car,
  CheckCircle2,
  Info,
  ShieldAlert
} from 'lucide-react';
import { getOrCreateConversation } from '@/services/messages';
import type { Listing, BlockedRange } from '@/types';
import { formatCurrency } from '@/lib/utils';
import BookingCalendar from '@/components/booking/BookingCalendar';
import { DateRange } from 'react-day-picker';
import { format } from 'date-fns';
import ProtectionExplainer from '@/components/trust/ProtectionExplainer';
import { getAvailability } from '@/services/listings';
import { PRICING_CONFIG } from '@/lib/pricing';
import TrustBadge, { getOwnerTrustVariant } from '@/components/trust/TrustBadge';
import OwnerTrustCard, { OwnerTrustData } from '@/components/OwnerTrustCard';
import { trackEvent } from '@/lib/analytics';
import { supabase } from '@/lib/supabase';
import { resolveCanonicalListingVisibilityAndCta } from '@/lib/compliance/gates';
import { getListingReviewsPaginated, Review, submitCompletedBookingReview, disputeReview, getOwnerRenterRatingSummary, RealOwnerRatingSummary } from '@/services/reviews';

const CONDITION_COLORS: Record<string, string> = { 
  'New': 'bg-brand-600 text-white', 
  'Like New': 'bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300', 
  'Good': 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300', 
  'Fair': 'bg-surface-subtle text-text-secondary' 
};

function CarRentalModeSelector({
  offersSelfDrive,
  offersWithDriver,
  selfDrivePrice,
  withDriverPrice,
  driverNotes,
  selectedMode,
  onSelectMode,
  isHighlighted = false,
}: {
  offersSelfDrive: boolean;
  offersWithDriver: boolean;
  selfDrivePrice: number;
  withDriverPrice: number;
  driverNotes?: string | null;
  selectedMode: 'SELF_DRIVE' | 'WITH_DRIVER' | null;
  onSelectMode: (mode: 'SELF_DRIVE' | 'WITH_DRIVER') => void;
  isHighlighted?: boolean;
}) {
  const hasBoth = offersSelfDrive && offersWithDriver;

  if (hasBoth) {
    return (
      <div 
        className={`space-y-2.5 p-2 rounded-2xl transition-all duration-300 ${
          isHighlighted 
            ? 'ring-2 ring-amber-500 bg-amber-50/60 dark:bg-amber-950/30 animate-pulse' 
            : ''
        }`}
        role="radiogroup" 
        aria-label="Car Driving Option"
      >
        <div className="flex items-center justify-between">
          <label className="block text-xs font-bold uppercase tracking-wider text-text-muted">
            Driving Option <span className="text-amber-600 dark:text-amber-400">*</span>
          </label>
          {!selectedMode && (
            <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-100/70 dark:bg-amber-950/60 px-2 py-0.5 rounded-full">
              Selection required
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {/* Self Drive Card */}
          <button
            type="button"
            role="radio"
            aria-checked={selectedMode === 'SELF_DRIVE'}
            tabIndex={selectedMode === 'SELF_DRIVE' || !selectedMode ? 0 : -1}
            onClick={() => onSelectMode('SELF_DRIVE')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectMode('SELF_DRIVE');
              } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                onSelectMode('WITH_DRIVER');
              }
            }}
            className={`p-3.5 rounded-2xl border text-left transition-all duration-200 flex flex-col justify-between relative cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${
              selectedMode === 'SELF_DRIVE'
                ? 'border-brand-primary bg-brand-50/80 dark:bg-brand-950/40 ring-2 ring-brand-primary shadow-sm scale-[1.01]'
                : 'border-border-subtle bg-surface-lowest hover:border-border-strong hover:bg-surface-subtle/50'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="w-8 h-8 rounded-xl bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                <Car className="w-4 h-4" />
              </div>
              <div className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${
                selectedMode === 'SELF_DRIVE'
                  ? 'border-brand-primary bg-brand-primary text-white'
                  : 'border-border-subtle bg-surface-lowest'
              }`}>
                {selectedMode === 'SELF_DRIVE' && <CheckCircle2 className="w-3.5 h-3.5" />}
              </div>
            </div>

            <div>
              <span className="text-xs font-bold text-text-primary block">
                Self Drive
              </span>
              <span className="text-sm font-black text-brand-primary mt-0.5 block">
                ₹{selfDrivePrice.toLocaleString('en-IN')}<span className="text-[10px] font-medium text-text-muted">/day</span>
              </span>
              <span className="text-[10px] text-text-muted block mt-0.5">
                Renter drives
              </span>
            </div>
          </button>

          {/* With Driver Card */}
          <button
            type="button"
            role="radio"
            aria-checked={selectedMode === 'WITH_DRIVER'}
            tabIndex={selectedMode === 'WITH_DRIVER' ? 0 : -1}
            onClick={() => onSelectMode('WITH_DRIVER')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectMode('WITH_DRIVER');
              } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                onSelectMode('SELF_DRIVE');
              }
            }}
            className={`p-3.5 rounded-2xl border text-left transition-all duration-200 flex flex-col justify-between relative cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary ${
              selectedMode === 'WITH_DRIVER'
                ? 'border-purple-600 dark:border-purple-400 bg-purple-50/80 dark:bg-purple-950/40 ring-2 ring-purple-600 dark:ring-purple-400 shadow-sm scale-[1.01]'
                : 'border-border-subtle bg-surface-lowest hover:border-border-strong hover:bg-surface-subtle/50'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                <UserCheck className="w-4 h-4" />
              </div>
              <div className={`w-4 h-4 rounded-full border flex items-center justify-center transition-colors ${
                selectedMode === 'WITH_DRIVER'
                  ? 'border-purple-600 bg-purple-600 text-white'
                  : 'border-border-subtle bg-surface-lowest'
              }`}>
                {selectedMode === 'WITH_DRIVER' && <CheckCircle2 className="w-3.5 h-3.5" />}
              </div>
            </div>

            <div>
              <span className="text-xs font-bold text-text-primary block">
                With Driver
              </span>
              <span className="text-sm font-black text-purple-700 dark:text-purple-400 mt-0.5 block">
                ₹{withDriverPrice.toLocaleString('en-IN')}<span className="text-[10px] font-medium text-text-muted">/day</span>
              </span>
              <span className="text-[10px] text-text-muted block mt-0.5">
                Chauffeur included
              </span>
            </div>
          </button>
        </div>

        {selectedMode === 'WITH_DRIVER' && driverNotes && (
          <div className="flex items-start gap-2.5 text-xs text-purple-900 dark:text-purple-200 bg-purple-50 dark:bg-purple-950/40 p-3 rounded-2xl border border-purple-200 dark:border-purple-800/60 leading-relaxed">
            <Info className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
            <div>
              <strong className="font-bold">Driver Guidelines:</strong> {driverNotes}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (offersWithDriver) {
    return (
      <div className="space-y-2 p-3.5 rounded-2xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-900/40">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-purple-900 dark:text-purple-300 flex items-center gap-1.5">
            <UserCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span>Chauffeur Driven Only</span>
          </span>
          <span className="text-xs font-black text-purple-700 dark:text-purple-400">
            ₹{withDriverPrice.toLocaleString('en-IN')}/day
          </span>
        </div>
        {driverNotes && (
          <div className="flex items-start gap-2 text-[11px] text-purple-800 dark:text-purple-300 mt-1.5 pt-1.5 border-t border-purple-200/50 dark:border-purple-800/50">
            <Info className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
            <span><strong>Driver Notes:</strong> {driverNotes}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/40 flex items-center justify-between">
      <span className="text-xs font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
        <Car className="w-4 h-4 text-blue-600 dark:text-blue-400" />
        <span>Self Drive Only</span>
      </span>
      <span className="text-xs font-black text-blue-700 dark:text-blue-400">
        ₹{selfDrivePrice.toLocaleString('en-IN')}/day
      </span>
    </div>
  );
}

export default function ListingDetailClient({
  initialListing,
  initialBlockedRanges,
}: {
  initialListing: Listing;
  initialBlockedRanges: BlockedRange[];
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [listing] = useState<Listing>(initialListing);
  const [blockedRanges, setBlockedRanges] = useState<BlockedRange[]>(initialBlockedRanges);
  const [isMobileCalendarVisible, setIsMobileCalendarVisible] = useState(false);
  const [ratingSummary, setRatingSummary] = useState<RealOwnerRatingSummary | null>(null);
  const [canonicalCtaMode, setCanonicalCtaMode] = useState<string>('INSTANT_ESCROW_CHECKOUT');
  const [isFoundingPartnerStore, setIsFoundingPartnerStore] = useState<boolean>(false);

  useEffect(() => {
    if (!listing.owner_id) return;
    const fetchStoreEligibility = async () => {
      try {
        const { data: store } = await supabase
          .from('v_public_store_directory')
          .select('*')
          .eq('owner_user_id', listing.owner_id)
          .maybeSingle();

        if (store) {
          const visibility = resolveCanonicalListingVisibilityAndCta(store, listing);
          setCanonicalCtaMode(visibility.bookingCtaMode);
          if (store.onboarding_status === 'APPROVED') {
            setIsFoundingPartnerStore(true);
          }
        }
      } catch (err) {
        console.warn('[ListingDetailClient] Store directory resolution warning:', err);
      }
    };
    fetchStoreEligibility();
  }, [listing.owner_id, listing]);

  useEffect(() => {
    if (listing.owner_id) {
      getOwnerRenterRatingSummary(listing.owner_id).then(setRatingSummary);
    }
  }, [listing.owner_id]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsMobileCalendarVisible(entry.isIntersecting);
      },
      { threshold: 0.1 }
    );

    const el = document.getElementById('booking-calendar-mobile');
    if (el) observer.observe(el);

    return () => {
      if (el) observer.unobserve(el);
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function loadFreshAvailability() {
      try {
        const res = await getAvailability(listing.id);
        if (active && res?.blockedRanges) {
          setBlockedRanges(res.blockedRanges as BlockedRange[]);
        }
      } catch (err) {
        console.warn('Failed to load fresh availability:', err);
      }
    }
    loadFreshAvailability();
    return () => {
      active = false;
    };
  }, [listing.id]);
  
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewsCount, setReviewsCount] = useState<number>(0);
  const [reviewsPage, setReviewsPage] = useState<number>(1);
  const [reviewsFilter, setReviewsFilter] = useState<number | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState<boolean>(true);

  const fetchReviews = useCallback(async () => {
    try {
      setReviewsLoading(true);
      const res = await getListingReviewsPaginated(listing.id, reviewsPage, 5, reviewsFilter);
      setReviews(res.reviews);
      setReviewsCount(res.totalCount);
    } catch (err) {
      console.warn('Failed to fetch reviews:', err);
    } finally {
      setReviewsLoading(false);
    }
  }, [listing.id, reviewsPage, reviewsFilter]);

  useEffect(() => {
    fetchReviews();

    // Track listing view (Phase 11)
    trackEvent('listing_view', {
      listing_id: listing.id,
      title: listing.title,
      category: listing.category,
      price: listing.price_per_day,
      city: listing.city,
    });

    const channel = supabase
      .channel(`listing-reviews-client-${listing.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'reviews',
        filter: `listing_id=eq.${listing.id}`
      }, () => {
        fetchReviews();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [listing.id, fetchReviews]);

  const reviewCount = reviewsCount;
  const averageRating = listing.rating_count && listing.rating_count > 0 
    ? (listing.total_ratings || 0) / listing.rating_count
    : 0;

  const [activeImg, setActiveImg] = useState(0);
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>();
  const [showProtection, setShowProtection] = useState(false);
  const [isLiked, setIsLiked] = useState(false);
  const [highlightMode, setHighlightMode] = useState(false);

  const images = listing.listing_images && listing.listing_images.length > 0 
    ? listing.listing_images.map(img => img.image_url) 
    : ['https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=900&q=85']; // Fallback

  const condition = listing.condition || 'Good';
  const deposit = listing.security_deposit || 0;

  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get('rentalMode') || searchParams.get('rental_mode');

  // Car Rental Mode Options
  const isCar = listing.category && ['cars', 'car'].includes(listing.category.toLowerCase());
  const offersSelfDrive = listing.offers_self_drive ?? listing.offersSelfDrive ?? (isCar ? !listing.offers_with_driver : false);
  const offersWithDriver = listing.offers_with_driver ?? listing.offersWithDriver ?? false;
  const selfDrivePrice = listing.self_drive_price_per_day ?? listing.selfDrivePricePerDay ?? listing.price_per_day;
  const withDriverPrice = listing.with_driver_price_per_day ?? listing.withDriverPricePerDay ?? listing.price_per_day;
  const driverNotes = listing.driver_notes ?? listing.driverNotes;

  const [selectedRentalMode, setSelectedRentalMode] = useState<'SELF_DRIVE' | 'WITH_DRIVER' | null>(() => {
    if (!isCar) return null;
    const urlMode = initialModeParam?.toUpperCase();
    if (urlMode === 'SELF_DRIVE' && offersSelfDrive) return 'SELF_DRIVE';
    if (urlMode === 'WITH_DRIVER' && offersWithDriver) return 'WITH_DRIVER';
    if (offersSelfDrive && !offersWithDriver) return 'SELF_DRIVE';
    if (!offersSelfDrive && offersWithDriver) return 'WITH_DRIVER';
    // When both modes are offered, require renter to explicitly select
    return null;
  });

  const hasBothModes = isCar && offersSelfDrive && offersWithDriver;
  const minCarPrice = Math.min(selfDrivePrice || Infinity, withDriverPrice || Infinity);
  const resolvedMinPrice = minCarPrice !== Infinity ? minCarPrice : (listing.price_per_day || 0);
  const activePrice = isCar
    ? (selectedRentalMode === 'WITH_DRIVER'
        ? withDriverPrice
        : selectedRentalMode === 'SELF_DRIVE'
        ? selfDrivePrice
        : resolvedMinPrice)
    : (listing.price_per_day || 0);

  const price = activePrice;
  
  const days = selectedRange?.from && selectedRange?.to 
    ? Math.max(1, Math.ceil((selectedRange.to.getTime() - selectedRange.from.getTime()) / 86400000)) 
    : 1;
  const subtotal = days * price;
  const serviceFee = Math.round(subtotal * PRICING_CONFIG.PLATFORM_FEE_RATE);
  const total = subtotal + serviceFee;
  const isOwnerOfListing = Boolean(user?.id && listing.owner_id === user.id);
  const isOffline = listing.status === 'archived' || listing.status === 'deleted' || listing.is_bookable === false || !listing.is_published;

  const handleBookNow = () => {
    if (isOffline) {
      toast.error('This item is no longer available for new bookings.');
      return;
    }

    if (isOwnerOfListing) {
      toast.error('You cannot book your own listing.');
      return;
    }

    if (isCar && !selectedRentalMode) {
      toast.error('Please select a driving option (Self Drive or With Driver).');
      setHighlightMode(true);
      setTimeout(() => setHighlightMode(false), 2500);
      const targetId = window.innerWidth >= 1024 ? 'car-rental-mode-selector-desktop' : 'car-rental-mode-selector-mobile';
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    if (!selectedRange?.from || !selectedRange?.to) {
      toast.error('Please select rental start and end dates to proceed');
      const isDesktop = window.innerWidth >= 1024;
      const targetId = isDesktop ? 'booking-calendar' : 'booking-calendar-mobile';
      const cal = document.getElementById(targetId);
      if (cal) {
        cal.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    if (selectedRange.from.toDateString() === selectedRange.to.toDateString()) {
      toast.error('Return date must be after pickup date. Please select at least 2 days.');
      return;
    }

    // Log booking intent telemetry
    trackEvent('booking_intent', {
      listing_id: listing.id,
      category: listing.category,
      price: price,
      days: days,
      subtotal: subtotal,
      total: total,
      rental_mode: selectedRentalMode,
    });
    
    const params = new URLSearchParams();
    params.append('item', listing.id);
    params.append('start', format(selectedRange.from, 'yyyy-MM-dd'));
    params.append('end', format(selectedRange.to, 'yyyy-MM-dd'));
    if (isCar && selectedRentalMode) {
      params.append('rentalMode', selectedRentalMode);
    }
    router.push(`/checkout?${params.toString()}`);
  };

  const handleChat = async () => {
    if (!user) {
      router.push(`/login?redirect=/listings/${listing.id}`);
      return;
    }

    try {
      const conv = await getOrCreateConversation(listing.id);
      if (conv) {
        router.push(`/dashboard/messages/${conv.id}`);
      }
    } catch (err) {
      console.error('Failed to start conversation:', err);
    }
  };

  return (
    <div className="min-h-dvh bg-surface-base pb-32">
      {/* Breadcrumb - Premium Minimal */}
      <script 
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            "itemListElement": [
              { 
                "@type": "ListItem", 
                "position": 1, 
                "name": "GoRentls", 
                "item": "https://www.gorentls.com/" 
              },
              { 
                "@type": "ListItem", 
                "position": 2, 
                "name": listing.category || "Vehicles", 
                "item": `https://www.gorentls.com/rent/${(listing.category || 'vehicles').toLowerCase().replace(/_/g, '-')}` 
              },
              { 
                "@type": "ListItem", 
                "position": 3, 
                "name": listing.city || "Hyderabad", 
                "item": `https://www.gorentls.com/rent/${(listing.category || 'vehicles').toLowerCase().replace(/_/g, '-')}/${(listing.city || 'Hyderabad').toLowerCase()}` 
              },
              { 
                "@type": "ListItem", 
                "position": 4, 
                "name": listing.title, 
                "item": `https://www.gorentls.com/listings/${listing.id}` 
              }
            ]
          })
        }}
      />
      <script 
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            "name": listing.title,
            "image": images,
            "description": listing.description || `Rent ${listing.title} on GoRentls, India's premier travel-vehicle marketplace.`,
            "category": listing.category || "Vehicles",
            "offers": {
              "@type": "Offer",
              "priceCurrency": "INR",
              "price": price,
              "priceValidUntil": "2027-12-31",
              "availability": listing.is_available !== false ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
              "seller": {
                "@type": "LocalBusiness",
                "name": listing.stores?.store_name || "Verified GoRentls Store Owner",
                "image": (listing.stores as any)?.store_logo_url || "https://www.gorentls.com/logo.png",
                "address": {
                  "@type": "PostalAddress",
                  "addressLocality": listing.city || "Hyderabad",
                  "addressRegion": "Telangana",
                  "addressCountry": "IN"
                }
              }
            },
            ...(reviewCount > 0 ? {
              "aggregateRating": {
                "@type": "AggregateRating",
                "ratingValue": averageRating.toFixed(1),
                "reviewCount": reviewCount,
                "bestRating": "5",
                "worstRating": "1"
              }
            } : {})
          })
        }}
      />
      <div className="bg-surface-lowest py-4 px-4 sm:px-6 lg:px-8 border-b border-border-subtle/10 hidden md:block">
        <nav aria-label="breadcrumb">
          <ol className="max-w-7xl mx-auto flex items-center gap-3 text-caption font-semibold uppercase tracking-wider text-black dark:text-slate-400">
            <li>
              <Link href="/" className="hover:text-brand-primary transition-colors">GoRentls</Link>
            </li>
            <li className="text-text-muted/40" aria-hidden="true">/</li>
            <li>
              <Link href={`/search?category=${encodeURIComponent((listing.category || '').toLowerCase())}`} className="hover:text-brand-primary transition-colors capitalize">
                {listing.category}
              </Link>
            </li>
            <li className="text-text-muted/40" aria-hidden="true">/</li>
            <li>
              <Link href={`/search?category=${encodeURIComponent((listing.category || '').toLowerCase())}&city=${encodeURIComponent(listing.city || 'Hyderabad')}`} className="hover:text-brand-primary transition-colors capitalize">
                {listing.city || 'Hyderabad'}
              </Link>
            </li>
            <li className="text-text-muted/40" aria-hidden="true">/</li>
            <li className="text-text-primary truncate max-w-[250px] font-bold normal-case tracking-normal text-body-md" aria-current="page">
              {listing.title}
            </li>
          </ol>
        </nav>
      </div>

      <div className="max-w-7xl mx-auto px-0 sm:px-6 lg:px-8 py-0 md:py-10">
        {isOffline && (
          <div className="mb-6 mx-4 sm:mx-0 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-sm font-semibold flex items-center gap-3 shadow-sm">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <div>
              <p className="font-bold">This listing is offline</p>
              <p className="text-xs text-amber-700 dark:text-amber-300 font-normal">
                This item is currently archived by the owner and is not accepting new bookings.
              </p>
            </div>
          </div>
        )}
        <main className="grid grid-cols-1 lg:grid-cols-12 gap-y-8 lg:gap-x-12 pb-28 lg:pb-0">
          
          {/* ── Left Column: Media & Listing details ─────────────────────────── */}
          <div className="lg:col-span-8 flex flex-col gap-8 md:gap-12">
            
            {/* Gallery Section */}
            <section className="relative w-full aspect-[4/3] md:aspect-[16/9] md:rounded-[2rem] overflow-hidden shadow-md bg-surface-subtle group">
              {/* Mobile Top Overlay Nav */}
              <div className="fixed top-0 left-0 right-0 p-4 pt-[calc(1rem+env(safe-area-inset-top))] flex justify-between items-center z-50 md:hidden bg-gradient-to-b from-black/40 via-black/10 to-transparent pointer-events-none">
                <button 
                  onClick={() => router.back()}
                  className="p-3 bg-surface-lowest/90 backdrop-blur-md rounded-full shadow-md active:scale-95 transition-all text-text-primary pointer-events-auto"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button 
                  onClick={() => setIsLiked(!isLiked)}
                  className="p-3 bg-surface-lowest/90 backdrop-blur-md rounded-full shadow-md active:scale-95 transition-all text-text-primary pointer-events-auto"
                >
                  <Heart className={`w-5 h-5 transition-colors ${isLiked ? 'fill-rose-500 text-rose-500' : 'text-text-primary'}`} />
                </button>
              </div>

              {/* Main Image */}
              <div className="relative w-full h-full">
                <Image 
                  src={images[activeImg]} 
                  alt={listing.title} 
                  fill 
                  className="object-cover" 
                  sizes="(max-width: 1024px) 100vw, 66vw" 
                  priority 
                />
              </div>
              
              {/* Desktop Navigation Chevrons */}
              {images.length > 1 && (
                <>
                  <button 
                    onClick={() => setActiveImg(i => (i - 1 + images.length) % images.length)}
                    className="absolute left-6 top-1/2 -translate-y-1/2 w-12 h-12 bg-surface-lowest/90 backdrop-blur-md rounded-full md:flex hidden items-center justify-center shadow-lg hover:bg-surface-lowest transition-all active:scale-90 opacity-0 group-hover:opacity-100 z-10 text-text-primary"
                  >
                    <ChevronLeft className="w-6 h-6" />
                  </button>
                  <button 
                    onClick={() => setActiveImg(i => (i + 1) % images.length)}
                    className="absolute right-6 top-1/2 -translate-y-1/2 w-12 h-12 bg-surface-lowest/90 backdrop-blur-md rounded-full md:flex hidden items-center justify-center shadow-lg hover:bg-surface-lowest transition-all active:scale-90 opacity-0 group-hover:opacity-100 z-10 text-text-primary"
                  >
                    <ChevronRight className="w-6 h-6" />
                  </button>
                </>
              )}

              {/* Carousel Indicators (Dots) */}
              {images.length > 1 && (
                <div className="absolute bottom-6 left-0 right-0 flex justify-center gap-2 z-10">
                  {images.map((_, i) => (
                    <button
                      key={i}
                      onClick={() => setActiveImg(i)}
                      className={`w-2 h-2 rounded-full transition-all duration-300 ${activeImg === i ? 'bg-surface-lowest w-5' : 'bg-surface-lowest/50 hover:bg-surface-lowest/80'}`}
                      aria-label={`Go to slide ${i + 1}`}
                    />
                  ))}
                </div>
              )}

              {/* Float Condition Badge */}
              <div 
                title={`Item Condition: ${condition}`}
                className={`absolute top-6 left-6 px-4 py-1.5 rounded-full text-xs font-bold shadow-md hidden md:block cursor-help ${CONDITION_COLORS[condition] || 'bg-brand-600 text-white'}`}
              >
                Condition: {condition}
              </div>
            </section>

            {/* Thumbnails Row (Desktop Only) */}
            {images.length > 1 && (
              <div className="hidden md:flex gap-3 overflow-x-auto pb-2 scrollbar-hide">
                {images.map((img, i) => (
                  <button 
                    key={i} 
                    onClick={() => setActiveImg(i)}
                    className={`flex-shrink-0 w-28 h-18 rounded-2xl overflow-hidden transition-all duration-300 relative ${activeImg === i ? 'ring-3 ring-brand-600 ring-offset-2 scale-95 opacity-100' : 'opacity-50 hover:opacity-100'}`}
                  >
                    <Image src={img} alt="" fill className="object-cover" sizes="112px" />
                  </button>
                ))}
              </div>
            )}

            {/* Header Details Card */}
            <div className="px-4 sm:px-0 flex flex-col gap-6">
              
              {/* Category, Rating, Location Pill Band */}
              <div className="flex flex-wrap items-center gap-3 text-caption font-bold text-text-secondary">
                <span className="px-4 py-1.5 bg-brand-50 dark:bg-brand-950/20 text-brand-600 dark:text-brand-300 text-xs font-bold rounded-full uppercase tracking-wider">
                  {listing.category} • {condition} Condition
                </span>
                
                {reviewCount > 0 ? (
                  <div className="flex items-center gap-1.5 px-3 py-1 bg-surface-subtle rounded-full text-text-primary">
                    <Star className="w-4 h-4 fill-trust-gold text-trust-gold" />
                    <span className="font-bold">
                      {averageRating.toFixed(1)}
                    </span>
                    <span className="text-text-muted font-normal text-xs">
                      ({reviewCount} {reviewCount > 1 ? 'Reviews' : 'Review'})
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 px-3 py-1 bg-surface-subtle rounded-full text-text-muted text-xs font-semibold">
                    <span>New Listing</span>
                  </div>
                )}
                
                <TrustBadge variant={getOwnerTrustVariant(listing.owner?.kycStatus, undefined)} size="sm" />

                {listing.is_available === false && (
                  <span className="px-3 py-1 bg-rose-50 dark:bg-rose-950/20 text-rose-600 dark:text-rose-400 text-xs font-bold rounded-full">
                    Currently Booked
                  </span>
                )}
              </div>

              {/* Main Title & Price */}
              <div className="flex flex-col gap-3">
                <h1 className="text-display-hero font-extrabold text-text-primary tracking-tight leading-tight">
                  {listing.title}
                </h1>
                
                {/* Mobile Daily Rate Display */}
                <div className="flex items-baseline gap-1 lg:hidden mt-1">
                   <span className="text-3xl font-black text-text-primary">{formatCurrency(price)}</span>
                   <span className="text-text-secondary font-bold text-base">/ day</span>
                </div>

                {/* Location Interactive Link */}
                <div className="flex items-center gap-2 text-text-secondary font-semibold mt-2">
                  <MapPin className="w-5 h-5 text-brand-primary shrink-0" />
                  {listing.location || listing.city ? (
                    <a
                      href={
                        listing.map_url ||
                        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          [listing.location, listing.city, listing.state].filter(Boolean).join(', ')
                        )}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-brand-primary hover:text-brand-hover hover:underline transition-colors flex items-center gap-1 group/loc text-body-md"
                    >
                      <span>{[listing.location, listing.city, listing.state].filter(Boolean).join(', ')}</span>
                      <span className="text-xs text-brand-primary/60 group-hover/loc:translate-x-0.5 group-hover/loc:-translate-y-0.5 transition-transform font-bold">↗</span>
                    </a>
                  ) : (
                    <span className="text-body-md">{listing.stores?.store_city || listing.city || 'Hyderabad'}</span>
                  )}
                </div>
              </div>

              {/* Trust Badging Line */}
              <div className="flex flex-wrap gap-3 py-4 border-y border-border-subtle/40">
                <div className="flex items-center gap-2 bg-surface-subtle px-4 py-2 rounded-full text-label-md font-semibold text-text-primary">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 fill-emerald-600/15" />
                  <span>GoRentls Verified Listing</span>
                </div>
                {listing.security_deposit && Number(listing.security_deposit) > 0 ? (
                  <div className="flex items-center gap-2 bg-surface-subtle px-4 py-2 rounded-full text-label-md font-semibold text-text-primary">
                    <ShieldCheck className="w-4 h-4 text-brand-primary fill-brand-primary/10" />
                    <span>Damage Protection Available</span>
                  </div>
                ) : null}
              </div>
            </div>

            {/* Owner Premium Profile Card */}
            <div className="mx-4 sm:mx-0 p-6 bg-surface-lowest rounded-3xl border border-border-subtle/30 shadow-[0px_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row items-center sm:items-stretch gap-6 transition-all hover:shadow-[0px_8px_30px_rgba(11,28,48,0.06)]">
              {/* Profile Avatar Container */}
              <div className="relative w-16 h-16 sm:w-20 sm:h-20 bg-brand-600 text-white rounded-2xl flex items-center justify-center font-extrabold text-2xl sm:text-3xl flex-shrink-0 shadow-lg shadow-brand-600/10">
                {(listing.stores as any)?.store_logo_url ? (
                  <Image 
                    src={(listing.stores as any).store_logo_url} 
                    alt={listing.stores?.store_name || 'O'} 
                    fill 
                    className="object-cover rounded-2xl" 
                  />
                ) : (
                  <span className="select-none">{(listing.stores?.store_name?.[0] || listing.owner?.fullName?.[0] || 'O').toUpperCase()}</span>
                )}
                {/* Verified Owner Bubble */}
                {listing.owner?.kycStatus === 'APPROVED' && (
                  <div className="absolute -bottom-1 -right-1 bg-emerald-600 text-white p-1 rounded-full border-2 border-surface-lowest shadow-sm">
                    <ShieldCheck className="w-3.5 h-3.5 fill-white text-emerald-600" />
                  </div>
                )}
              </div>

              {/* Owner text credentials */}
              <div className="flex-1 flex flex-col justify-center text-center sm:text-left gap-1">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-center sm:justify-start">
                  <h3 className="text-body-lg font-bold text-text-primary leading-tight">
                    {listing.stores?.store_name || listing.owner?.fullName || 'Verified Owner'}
                  </h3>
                  <TrustBadge variant={getOwnerTrustVariant(listing.owner?.kycStatus, undefined)} size="sm" />
                </div>
                <div className="text-caption font-semibold text-text-secondary dark:text-slate-400 mt-1 flex items-center gap-1.5 justify-center sm:justify-start">
                  <span>Chat Available</span>
                  {reviewCount > 0 && (
                    <>
                      <span>•</span>
                      <span className="flex items-center gap-0.5 font-bold text-text-primary dark:text-white">
                        {averageRating.toFixed(1)} 
                        <Star className="w-3 h-3 fill-trust-gold text-trust-gold inline" /> 
                        ({reviewCount} {reviewCount > 1 ? 'Reviews' : 'Review'})
                      </span>
                    </>
                  )}
                </div>
                <p className="text-xs text-text-tertiary dark:text-slate-400 mt-0.5">
                  {listing.owner?.kycStatus === 'APPROVED' ? 'KYC Identity Verified' : 'KYC Verification Pending'}
                </p>
              </div>

              {/* Mobile Actions Container */}
              <div className="flex w-full sm:w-auto items-center justify-center gap-3">
                <button 
                  onClick={handleChat}
                  className="flex-1 sm:flex-initial px-6 py-3.5 bg-brand-50 hover:bg-brand-100 text-brand-600 text-sm font-bold rounded-full transition-all active:scale-95 flex items-center justify-center gap-2"
                >
                  <MessageSquare className="w-4 h-4" />
                  Chat
                </button>
                 <Link 
                  href={listing.owner?.fullName ? `/stores/${listing.owner.fullName.toLowerCase().replace(/[^a-z0-9]/g, '')}` : (listing.owner_id ? `/stores/${listing.owner_id}` : '/stores')} 
                  className="flex-1 sm:flex-initial px-6 py-3.5 bg-surface-subtle hover:bg-brand-50 text-text-primary text-sm font-bold rounded-full transition-all active:scale-95 text-center"
                >
                  Store
                </Link>
              </div>
            </div>

            {/* Trusted Owner Details Section */}
            <div className="mx-4 sm:mx-0">
              <OwnerTrustCard
                data={{
                  kycVerified: listing.owner?.kycStatus === 'APPROVED',
                  onTimeReturnRate: (listing.owner as any)?.onTimeReturnRate ?? 100,
                  completionRate: (listing.owner as any)?.completionRate ?? 100,
                  avgRating: ratingSummary?.platformAvgRating ?? (reviewCount > 0 ? averageRating : null),
                  totalCompletedRentals: ratingSummary?.platformReviewCount ?? (listing.owner as any)?.totalCompletedRentals ?? (reviewCount || 0),
                  ratingSource: ratingSummary?.ratingSource,
                  googleRating: ratingSummary?.googleRating,
                  googleReviewCount: ratingSummary?.googleReviewCount,
                }}
              />
            </div>

            {/* Dynamic specs Grid */}
            <div className="px-4 sm:px-0 flex flex-col gap-4">
              <h2 className="text-headline-md font-bold text-text-primary">Vehicle & Fleet Specifications</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Category</p>
                    <p className="font-bold text-text-primary text-sm">{listing.category}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Condition</p>
                    <p className="font-bold text-text-primary text-sm">{condition}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <MapPin className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Location</p>
                    <p className="font-bold text-text-primary text-sm">{listing.stores?.store_city || listing.city || 'Hyderabad'}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Assurance</p>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">Verified Direct Collection</p>
                  </div>
                </div>

                {/* Vehicle Specifications */}
                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                    👥
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Seating Capacity</p>
                    <p className="font-bold text-text-primary text-sm">{listing.seating_capacity || 4} Passenger Seats</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                    ❄️
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Air Conditioning</p>
                    <p className="font-bold text-text-primary text-sm">{listing.has_ac !== false ? 'Air Conditioned (AC)' : 'Non-AC'}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                    🚗
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Driver Option</p>
                    <p className="font-bold text-text-primary text-sm">
                      {listing.driver_option === 'with_driver' ? 'Chauffeur Driven Only' : listing.driver_option === 'self_drive' ? 'Self-Drive' : 'Self-Drive & Chauffeur'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                    ⛽
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Fuel & Transmission</p>
                    <p className="font-bold text-text-primary text-sm">
                      {listing.fuel_type || 'Diesel'} · {listing.transmission || 'Manual'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                    🛣️
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Daily KM Limit</p>
                    <p className="font-bold text-text-primary text-sm">
                      {listing.daily_km_limit ? `${listing.daily_km_limit} km/day` : 'Unlimited KM'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                    📋
                  </div>
                  <div>
                    <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Commercial Permit</p>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">
                      {listing.permit_type ? listing.permit_type.replace(/_/g, ' ') : 'Commercial Verified'}
                    </p>
                  </div>
                </div>

                {listing.specifications?.wattage && (
                  <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                    <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                      ⚡
                    </div>
                    <div>
                      <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Power Rating</p>
                      <p className="font-bold text-text-primary text-sm">{listing.specifications.wattage}</p>
                    </div>
                  </div>
                )}

                {listing.specifications?.technicianRequired !== undefined && (
                  <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                    <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center font-bold text-xs">
                      🛠️
                    </div>
                    <div>
                      <p className="text-xs font-bold text-text-muted uppercase tracking-wider mb-0.5">Setup Assistance</p>
                      <p className="font-bold text-text-primary text-sm">
                        {listing.specifications.technicianRequired ? 'Operator / technician required' : 'Self-operated setup'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Direct Settlement Banner */}
            <div className="mx-4 sm:mx-0 flex items-start gap-4 p-5 bg-emerald-50/60 dark:bg-emerald-950/20 rounded-3xl border border-emerald-200/50 dark:border-emerald-800/30 shadow-sm">
              <ShieldCheck className="w-6 h-6 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5" />
              <div className="text-sm text-emerald-950 dark:text-emerald-200 leading-relaxed font-semibold">
                <strong>Direct Travel Agency Counter Settlement</strong> — You pay an online booking token advance to confirm your vehicle reservation; remaining charter balance and security deposit are settled directly at the fleet counter upon vehicle inspection.
              </div>
            </div>

            {/* Description */}
            <div className="mx-4 sm:mx-0 bg-surface-lowest p-6 sm:p-8 rounded-[2rem] border border-border-subtle/20 shadow-[0px_4px_25px_rgba(11,28,48,0.02)]">
              <h2 className="text-headline-md font-bold text-text-primary mb-5">Description</h2>
              <div className="prose prose-slate max-w-none text-black dark:text-slate-300 leading-relaxed whitespace-pre-wrap text-sm sm:text-base font-medium">
                {listing.description || 'No description provided by the owner.'}
              </div>
            </div>



            {/* Rental Terms List Card */}
            <section className="mx-4 sm:mx-0 p-6 sm:p-8 rounded-[2rem] bg-surface-subtle border border-border-subtle/30 flex flex-col gap-6">
              <h2 className="text-headline-md font-bold text-text-primary flex items-center gap-3">
                <ShieldAlert className="w-5 h-5 text-brand-primary" />
                Rental Terms
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-body-md font-semibold text-text-secondary">
                <div className="flex items-start gap-3 p-2">
                  <Wallet className="w-5 h-5 text-brand-primary mt-1 shrink-0" />
                  <div>
                    <span className="font-bold text-text-primary block text-sm">Security Deposit</span> 
                    <span className="text-xs text-text-secondary font-medium">₹{deposit.toLocaleString('en-IN')} (Collected directly by owner, fully refundable upon safe return)</span>
                  </div>
                </div>
                
                <div className="flex items-start gap-3 p-2">
                  <Clock className="w-5 h-5 text-brand-primary mt-1 shrink-0" />
                  <div>
                    <span className="font-bold text-text-primary block text-sm">Pickup & Drop-off</span> 
                    <span className="text-xs text-text-secondary font-medium">Flexible slots between 9 AM and 8 PM</span>
                  </div>
                </div>

                <div className="flex items-start gap-3 p-2">
                  <RotateCcw className="w-5 h-5 text-brand-primary mt-1 shrink-0" />
                  <div>
                    <span className="font-bold text-text-primary block text-sm">Cancellation</span> 
                    <span className="text-xs text-text-secondary font-medium">Free cancellation up to 24 hours prior to pickup</span>
                  </div>
                </div>
              </div>
            </section>

            {/* MOBILE-ONLY: Booking Calendar */}
            <div id="booking-calendar-mobile" className="mx-4 sm:mx-0 lg:hidden scroll-mt-6">
              <div className="p-6 sm:p-8 rounded-[2rem] bg-surface-lowest border border-border-subtle/40 shadow-md flex flex-col gap-6">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-text-tertiary font-bold text-xs uppercase tracking-widest mb-1">Rental Price</p>
                    <div className="flex items-end gap-1.5">
                      {isCar && hasBothModes && !selectedRentalMode && (
                        <span className="text-xs font-semibold text-text-muted pb-1">From</span>
                      )}
                      <span className="text-3xl font-extrabold text-text-primary tracking-tight">{formatCurrency(price)}</span>
                      <span className="text-text-secondary font-bold text-sm pb-0.5">/ day</span>
                    </div>
                  </div>
                  {listing.is_available === false && (
                    <span className="px-3 py-1 bg-rose-50 text-rose-600 text-xs font-bold rounded-full border border-rose-100">
                      Currently Unavailable
                    </span>
                  )}
                </div>

                {isCar && (offersSelfDrive || offersWithDriver) && (
                  <div id="car-rental-mode-selector-mobile">
                    <CarRentalModeSelector
                      offersSelfDrive={offersSelfDrive}
                      offersWithDriver={offersWithDriver}
                      selfDrivePrice={selfDrivePrice}
                      withDriverPrice={withDriverPrice}
                      driverNotes={driverNotes}
                      selectedMode={selectedRentalMode}
                      onSelectMode={setSelectedRentalMode}
                      isHighlighted={highlightMode}
                    />
                  </div>
                )}

                <BookingCalendar
                  blockedRanges={blockedRanges}
                  selectedRange={selectedRange}
                  onSelect={setSelectedRange}
                  disabled={listing.is_available === false}
                />

                <div className="space-y-3 pt-4 border-t border-border-subtle/40">
                  {selectedRange?.from && selectedRange?.to && (
                    <div className="text-xs text-text-tertiary bg-surface-subtle p-2.5 rounded-xl border border-border-subtle/50 mb-3 font-semibold">
                      Range: {format(selectedRange.from, 'dd MMM')} → {format(selectedRange.to, 'dd MMM')} ({days} rental day{days > 1 ? 's' : ''})
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-semibold text-text-secondary">
                    <span>{formatCurrency(price)} × {days} day{days > 1 ? 's' : ''}</span>
                    <span className="text-text-primary font-bold">{formatCurrency(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold text-text-secondary">
                    <span>Service fee ({(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)</span>
                    <span className="text-text-primary font-bold">{formatCurrency(serviceFee)}</span>
                  </div>
                  <div className="flex justify-between items-end pt-3 border-t border-border-subtle/40">
                    <span className="font-bold text-text-primary">Total</span>
                    <span className="text-2xl font-black text-brand-primary">{formatCurrency(total)}</span>
                  </div>
                </div>

                {isOwnerOfListing ? (
                  <div className="flex flex-col gap-2 pt-4">
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-2xl text-amber-800 dark:text-amber-300 text-xs font-semibold text-center">
                      You are viewing your own listing. Manage this item from your Owner Dashboard.
                    </div>
                    <Link
                      href={`/owner/listings/${listing.id}/edit`}
                      className="h-14 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-md"
                    >
                      Edit This Listing
                    </Link>
                  </div>
                ) : (
                  <div className="flex gap-3 pt-4">
                    {isOffline ? (
                      <button
                        disabled
                        className="flex-1 h-14 bg-surface-subtle border border-border text-text-muted rounded-full font-bold text-sm cursor-not-allowed flex items-center justify-center gap-2"
                      >
                        This item is no longer available for new bookings
                      </button>
                    ) : (
                      <button
                        onClick={handleBookNow}
                        disabled={listing.is_available === false}
                        className={`flex-1 h-14 rounded-full font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-md active:scale-95 ${
                          isCar && !selectedRentalMode
                            ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/10'
                            : 'bg-brand-600 hover:bg-brand-500 disabled:opacity-50 disabled:grayscale text-white shadow-brand-600/10'
                        }`}
                      >
                        <Zap className="w-4 h-4 fill-white" />
                        {isCar && !selectedRentalMode
                          ? 'Select Driving Option'
                          : (!selectedRange?.from || !selectedRange?.to)
                          ? 'Select Dates & Book'
                          : selectedRentalMode === 'WITH_DRIVER'
                          ? 'Book Car With Driver →'
                          : selectedRentalMode === 'SELF_DRIVE'
                          ? 'Book Self-Drive Car →'
                          : 'Book Now'}
                      </button>
                    )}

                    <button
                      onClick={handleChat}
                      className="h-14 px-5 border border-brand-primary/20 text-brand-primary hover:bg-brand-primary/5 rounded-full font-bold text-sm transition-colors flex items-center justify-center gap-2"
                      aria-label="Message Owner"
                    >
                      <MessageSquare className="w-4 h-4" />
                      Message Owner
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Reviews Feed Section */}
            <section className="px-4 sm:px-0 flex flex-col gap-6 pt-10 border-t border-border-subtle/30 mt-10">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <h3 className="text-headline-md font-bold text-text-primary">
                  Renter Reviews ({reviewsCount})
                </h3>

                {/* Star Filter buttons */}
                {reviewsCount > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: 'All', value: null },
                      { label: '5 ★', value: 5 },
                      { label: '4 ★', value: 4 },
                      { label: '3 ★ & Below', value: 3 }
                    ].map((btn) => {
                      const isActive = reviewsFilter === btn.value;
                      return (
                        <button
                          key={btn.label}
                          onClick={() => {
                            setReviewsFilter(btn.value);
                            setReviewsPage(1);
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all border ${
                            isActive
                              ? 'bg-brand-primary text-white border-brand-primary'
                              : 'bg-surface-lowest text-text-secondary border-border-subtle hover:bg-surface-subtle'
                          }`}
                        >
                          {btn.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {reviewsLoading ? (
                <div className="py-12 flex items-center justify-center">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-primary" />
                </div>
              ) : reviews.length > 0 ? (
                <div className="space-y-6">
                  {/* Reviews List */}
                  <div className="flex flex-col gap-4">
                    {reviews.map((r) => (
                      <div key={r.id} className="p-6 bg-surface-lowest rounded-2xl border border-border-subtle/30 shadow-[0_2px_10px_rgba(11,28,48,0.01)] space-y-3">
                        <div className="flex justify-between items-start gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-text-primary">{r.reviewer?.full_name}</span>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 text-[9px] font-bold uppercase tracking-wider flex items-center gap-0.5">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span> Verified
                              </span>
                            </div>
                            <div className="flex items-center gap-1">
                              {[...Array(5)].map((_, i) => (
                                <Star 
                                  key={i} 
                                  className={`w-3.5 h-3.5 ${
                                    i < r.rating 
                                      ? 'text-[var(--trust-gold)] fill-[var(--trust-gold)]' 
                                      : 'text-text-muted fill-text-muted'
                                  }`} 
                                />
                              ))}
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-text-muted">
                            {new Date(r.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </span>
                        </div>
                        <p className="text-sm text-text-secondary leading-relaxed font-medium">
                          {r.comment}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Pagination */}
                  {reviewsCount > 5 && (
                    <div className="flex items-center justify-between pt-4 border-t border-border-subtle/20">
                      <button
                        onClick={() => setReviewsPage((prev) => Math.max(1, prev - 1))}
                        disabled={reviewsPage === 1}
                        className="px-4 py-2 bg-surface-lowest border border-border-subtle rounded-xl text-xs font-bold text-text-primary hover:bg-surface-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                      >
                        Previous
                      </button>
                      <span className="text-xs font-semibold text-text-secondary">
                        Page {reviewsPage} of {Math.ceil(reviewsCount / 5)}
                      </span>
                      <button
                        onClick={() => setReviewsPage((prev) => Math.min(Math.ceil(reviewsCount / 5), prev + 1))}
                        disabled={reviewsPage >= Math.ceil(reviewsCount / 5)}
                        className="px-4 py-2 bg-surface-lowest border border-border-subtle rounded-xl text-xs font-bold text-text-primary hover:bg-surface-subtle disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-8 border border-dashed border-border-subtle rounded-3xl text-center">
                  <p className="text-sm text-text-secondary font-medium">
                    Be the first to rent and review this item! Completed bookings are eligible to review.
                  </p>
                </div>
              )}
            </section>

          </div>

          {/* Right Column: Sticky Booking Widget (Desktop) */}
          <div className="hidden lg:block lg:col-span-4" id="booking-calendar">
            <div className="sticky top-24 p-8 rounded-[2.2rem] bg-surface-lowest border border-border-subtle/40 shadow-[0px_10px_40px_rgba(11,28,48,0.06)] flex flex-col gap-6">
              
              <div>
                <p className="text-text-muted font-bold text-xs uppercase tracking-widest mb-1.5">Rental Price</p>
                <div className="flex items-end gap-1.5">
                  {isCar && hasBothModes && !selectedRentalMode && (
                    <span className="text-sm font-semibold text-text-muted pb-1.5">From</span>
                  )}
                  <span className="text-4xl font-extrabold text-text-primary tracking-tight">{formatCurrency(price)}</span>
                  <span className="text-text-secondary font-bold text-base pb-1">/ day</span>
                </div>
              </div>

              {isCar && (offersSelfDrive || offersWithDriver) && (
                <div id="car-rental-mode-selector-desktop">
                  <CarRentalModeSelector
                    offersSelfDrive={offersSelfDrive}
                    offersWithDriver={offersWithDriver}
                    selfDrivePrice={selfDrivePrice}
                    withDriverPrice={withDriverPrice}
                    driverNotes={driverNotes}
                    selectedMode={selectedRentalMode}
                    onSelectMode={setSelectedRentalMode}
                    isHighlighted={highlightMode}
                  />
                </div>
              )}

              <div className="space-y-4 pt-2">
                <BookingCalendar 
                  blockedRanges={blockedRanges}
                  selectedRange={selectedRange}
                  onSelect={setSelectedRange}
                  disabled={listing.is_available === false}
                />
              </div>

              <div className="space-y-4 pt-6 bg-surface-subtle -mx-8 px-8 py-6 rounded-b-[2.2rem] border-t border-border-subtle/30">
                {selectedRange?.from && selectedRange?.to && (
                  <div className="text-xs text-text-tertiary bg-surface-lowest p-2.5 rounded-xl border border-border-subtle/50 font-semibold mb-1">
                    Range: {format(selectedRange.from, 'dd MMM')} → {format(selectedRange.to, 'dd MMM')} ({days} rental day{days > 1 ? 's' : ''})
                  </div>
                )}
                <div className="flex justify-between text-sm font-semibold text-text-secondary">
                  <span>{formatCurrency(price)} × {days} day{days > 1 ? 's' : ''}</span>
                  <span className="text-text-primary font-bold">{formatCurrency(subtotal)}</span>
                </div>
                
                <div className="flex justify-between text-sm font-semibold text-text-secondary">
                  <span>Platform service fee ({(PRICING_CONFIG.PLATFORM_FEE_RATE * 100).toFixed(0)}%)</span>
                  <span className="text-text-primary font-bold">{formatCurrency(serviceFee)}</span>
                </div>

                <div className="flex justify-between items-end pt-5 mt-4 border-t border-border-subtle/50">
                  <span className="font-bold text-text-primary">Total amount</span>
                  <span className="text-2xl font-black text-brand-primary">{formatCurrency(total)}</span>
                </div>

                {isOwnerOfListing ? (
                  <div className="flex flex-col gap-2 mt-4">
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 rounded-2xl text-amber-800 dark:text-amber-300 text-xs font-semibold text-center">
                      You are viewing your own listing. Manage this item from your Owner Dashboard.
                    </div>
                    <Link
                      href={`/owner/listings/${listing.id}/edit`}
                      className="h-14 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-md"
                    >
                      Edit This Listing
                    </Link>
                  </div>
                ) : (
                  <div className="flex gap-3 mt-4">
                    {isOffline ? (
                      <button
                        disabled
                        className="flex-1 h-14 bg-surface-subtle border border-border text-text-muted rounded-full font-bold text-sm cursor-not-allowed flex items-center justify-center gap-2"
                      >
                        This item is no longer available for new bookings
                      </button>
                    ) : (
                      <button 
                        onClick={handleBookNow}
                        disabled={listing.is_available === false}
                        className={`flex-1 h-14 rounded-full font-bold text-sm transition-all flex items-center justify-center gap-2 shadow-md active:scale-98 group cursor-pointer ${
                          isCar && !selectedRentalMode
                            ? 'bg-amber-600 hover:bg-amber-500 text-white shadow-amber-600/10'
                            : 'bg-brand-600 hover:bg-brand-500 disabled:opacity-50 disabled:grayscale text-white shadow-brand-600/10'
                        }`}
                      >
                        <Zap className="w-4 h-4 fill-white group-hover:scale-110 transition-transform" />
                        {isCar && !selectedRentalMode
                          ? 'Select Driving Option'
                          : (!selectedRange?.from || !selectedRange?.to) 
                          ? 'Select Dates & Book' 
                          : selectedRentalMode === 'WITH_DRIVER'
                          ? 'Book Car With Driver →'
                          : selectedRentalMode === 'SELF_DRIVE'
                          ? 'Book Self-Drive Car →'
                          : `Book ${format(selectedRange.from, 'dd MMM')} – ${format(selectedRange.to, 'dd MMM')} →`}
                      </button>
                    )}

                    <button 
                      onClick={handleChat}
                      className="h-14 px-5 border border-brand-primary/20 text-brand-primary hover:bg-brand-primary/5 rounded-full font-bold text-sm transition-colors flex items-center justify-center gap-2 group cursor-pointer"
                      aria-label="Message Owner"
                    >
                      <MessageSquare className="w-4 h-4 group-hover:scale-110 transition-transform" />
                      Message Owner
                    </button>
                  </div>
                )}

                <div className="flex justify-center items-center gap-4 mt-2 pt-4 border-t border-border-subtle/40 text-xs font-bold text-text-muted uppercase tracking-wider">
                  {isFoundingPartnerStore && (
                    <div className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-bold">
                      <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span>Verified Founding Store</span>
                    </div>
                  )}
                  <div className="flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-trust-gold" />
                    <span>KYC Verified</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-trust-gold" />
                    <span>Direct Settlement</span>
                  </div>
                </div>

              </div>

            </div>
          </div>

        </main>
      </div>

      {/* Mobile Sticky Booking Action Bar */}
      {!isMobileCalendarVisible && (
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-background border-t border-border lg:hidden z-50 flex items-center gap-3 safe-bottom shadow-[0_-8px_30px_rgba(11,28,48,0.05)] pointer-events-auto">
          {isOwnerOfListing ? (
            <Link
              href={`/owner/listings/${listing.id}/edit`}
              className="flex-1 h-12 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-bold transition-all active:scale-95 text-sm shadow-sm flex items-center justify-center gap-2"
            >
              Manage Your Listing
            </Link>
          ) : (
            <>
              {isOffline ? (
                <button
                  disabled
                  className="flex-1 h-12 bg-surface-subtle border border-border text-text-muted rounded-full font-bold text-xs cursor-not-allowed flex items-center justify-center px-2 text-center"
                >
                  No longer available for new bookings
                </button>
              ) : canonicalCtaMode === 'FOUNDING_PARTNER_PRELAUNCH_HOLD' ? (
                <button
                  onClick={() => {
                    toast.success('You will be notified as soon as online escrow booking opens for this founding store!');
                  }}
                  className="flex-1 h-12 bg-indigo-600 hover:bg-indigo-500 text-white rounded-full font-bold text-xs transition-all active:scale-95 flex items-center justify-center gap-1.5 px-3 text-center cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>Verified Store — Online Escrow Opening Soon</span>
                </button>
              ) : (
                <button 
                  onClick={handleBookNow}
                  disabled={listing.is_available === false}
                  className={`flex-1 h-12 rounded-full font-bold transition-all active:scale-95 text-sm shadow-sm cursor-pointer flex items-center justify-center gap-2 ${
                    isCar && !selectedRentalMode
                      ? 'bg-amber-600 hover:bg-amber-500 text-white'
                      : 'bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white'
                  }`}
                >
                  <Zap className="h-4 w-4 fill-white" />
                  {isCar && !selectedRentalMode
                    ? 'Select Driving Option'
                    : (!selectedRange?.from || !selectedRange?.to) 
                    ? '⚡ Select Dates & Book' 
                    : selectedRentalMode === 'WITH_DRIVER'
                    ? 'Book Car With Driver →'
                    : selectedRentalMode === 'SELF_DRIVE'
                    ? 'Book Self-Drive Car →'
                    : `Book ${format(selectedRange.from, 'dd MMM')} – ${format(selectedRange.to, 'dd MMM')} →`}
                </button>
              )}
              <button 
                onClick={handleChat}
                className="h-12 w-12 border border-border bg-background hover:bg-surface-subtle text-text-primary rounded-full flex items-center justify-center shrink-0 transition-all active:scale-95 cursor-pointer"
                aria-label="Message Owner"
              >
                <MessageSquare className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
      )}

      <ProtectionExplainer isOpen={showProtection} onClose={() => setShowProtection(false)} />
    </div>
  );
}
