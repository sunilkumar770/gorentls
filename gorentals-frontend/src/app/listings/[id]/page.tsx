'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams, useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { 
  Star, 
  MapPin, 
  ShieldCheck, 
  Calendar, 
  ChevronLeft, 
  ChevronRight, 
  Package, 
  Zap, 
  Loader2, 
  MessageSquare, 
  ArrowLeft, 
  Heart,
  Wallet,
  Clock,
  RotateCcw,
  UserCheck,
  ShieldAlert,
  Info
} from 'lucide-react';
import { getListing, getAvailability } from '@/services/listings';
import { startConversation } from '@/services/messages';
import type { Listing, BlockedRange } from '@/types';
import { formatCurrency } from '@/lib/utils';
import BookingCalendar from '@/components/booking/BookingCalendar';
import { DateRange } from 'react-day-picker';
import { format } from 'date-fns';
import TrustBar from '@/components/trust/TrustBar';
import ProtectionExplainer from '@/components/trust/ProtectionExplainer';

const CONDITION_COLORS: Record<string, string> = { 
  'New': 'bg-brand-600 text-white', 
  'Like New': 'bg-brand-50 text-brand-700 dark:bg-brand-900/30 dark:text-brand-300', 
  'Good': 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300', 
  'Fair': 'bg-surface-subtle text-text-secondary' 
};

export default function ListingDetailPage() {
  const { id } = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [activeImg, setActiveImg] = useState(0);
  const [blockedRanges, setBlockedRanges] = useState<BlockedRange[]>([]);
  const [selectedRange, setSelectedRange] = useState<DateRange | undefined>();
  const [showProtection, setShowProtection] = useState(false);
  const [isLiked, setIsLiked] = useState(false);

  useEffect(() => {
    if (!id) return;
    
    async function fetchData() {
      try {
        setLoading(true);
        const [listingData, availabilityData] = await Promise.all([
          getListing(id as string),
          getAvailability(id as string)
        ]);
        
        if (listingData) {
          setListing(listingData);
        } else {
          setError('Listing not found');
        }
        
        if (availabilityData) {
          setBlockedRanges(availabilityData.blockedRanges);
        }
      } catch (err) {
        setError('Failed to load listing details');
        console.error(err);
      } finally {
        setLoading(false);
      }
    }

    fetchData();
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen bg-surface-base flex flex-col items-center justify-center gap-6">
        <div className="relative flex items-center justify-center">
          <Loader2 className="w-12 h-12 text-brand-600 animate-spin" />
          <div className="absolute w-6 h-6 rounded-full bg-brand-100 dark:bg-brand-900/30 animate-ping" />
        </div>
        <p className="text-text-secondary font-medium tracking-wide animate-pulse">Loading premium gear details...</p>
      </div>
    );
  }

  if (error || !listing) {
    return (
      <div className="min-h-screen bg-surface-base flex flex-col items-center justify-center p-4 text-center">
        <div className="w-24 h-24 bg-rose-50 dark:bg-rose-950/20 rounded-[2rem] flex items-center justify-center mb-8 shadow-sm">
          <Package className="w-12 h-12 text-rose-500" />
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight mb-3">Oops! {error || 'Listing not found'}</h1>
        <p className="text-text-secondary max-w-md mb-8 leading-relaxed">We couldn&apos;t find the gear you&apos;re looking for. It might have been removed or the link is broken.</p>
        <Link href="/search" className="px-8 py-4 bg-brand-600 hover:bg-brand-500 text-white rounded-full font-bold shadow-md transition-all active:scale-95">
          Browse Other Gear
        </Link>
      </div>
    );
  }

  const images = listing.listing_images?.length > 0 
    ? listing.listing_images.map(img => img.image_url) 
    : ['https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=900&q=85']; // Fallback

  const condition = listing.condition || 'Good';
  const price = listing.price_per_day || 0;
  const deposit = listing.security_deposit || 0;
  
  const days = selectedRange?.from && selectedRange?.to 
    ? Math.max(1, Math.ceil((selectedRange.to.getTime() - selectedRange.from.getTime()) / 86400000) + 1) 
    : 1;
  const subtotal = days * price;
  const serviceFee = Math.round(subtotal * 0.1);
  const total = subtotal + serviceFee;

  const handleBookNow = () => {
    if (!selectedRange?.from || !selectedRange?.to) {
      // Try mobile calendar first (visible on mobile), then desktop
      const cal =
        document.getElementById('booking-calendar-mobile') ||
        document.getElementById('booking-calendar');
      if (cal) {
        cal.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }
    
    const params = new URLSearchParams();
    params.append('id', listing.id);
    params.append('start', format(selectedRange.from, 'yyyy-MM-dd'));
    params.append('end', format(selectedRange.to, 'yyyy-MM-dd'));
    router.push(`/book?${params.toString()}`);
  };

  const handleChat = async () => {
    if (!user) {
      router.push(`/login?redirect=/listings/${listing.id}`);
      return;
    }

    try {
      const conv = await startConversation(
        listing.id,
        `Hi, I'm interested in renting your ${listing.title}.`
      );
      if (conv) {
        router.push(`/dashboard/messages/${conv.id}`);
      }
    } catch (err) {
      console.error('Failed to start conversation:', err);
    }
  };

  return (
    <div className="min-h-screen bg-surface-base pb-32">
      {/* Breadcrumb - Premium Minimal */}
      <div className="bg-surface-lowest py-4 px-4 sm:px-6 lg:px-8 border-b border-border-subtle/10 hidden md:block">
        <div className="max-w-7xl mx-auto flex items-center gap-3 text-caption font-semibold uppercase tracking-wider text-black dark:text-slate-400">
          <Link href="/" className="hover:text-brand-primary transition-colors">Home</Link>
          <span className="text-text-muted/40">/</span>
          <Link href="/search" className="hover:text-brand-primary transition-colors">Browse</Link>
          <span className="text-text-muted/40">/</span>
          <span className="text-text-primary truncate max-w-[250px] font-bold normal-case tracking-normal text-body-md">{listing.title}</span>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-0 sm:px-6 lg:px-8 py-0 md:py-10">
        <main className="grid grid-cols-1 lg:grid-cols-12 gap-y-8 lg:gap-x-12">
          
          {/* ── Left Column: Media & Listing details ─────────────────────────── */}
          <div className="lg:col-span-8 flex flex-col gap-8 md:gap-12">
            
            {/* Gallery Section */}
            <section className="relative w-full aspect-[4/3] md:aspect-[16/9] md:rounded-[2rem] overflow-hidden shadow-md bg-surface-subtle group">
              {/* Mobile Top Overlay Nav */}
              <div className="absolute top-0 left-0 right-0 p-4 flex justify-between items-center z-10 md:hidden bg-gradient-to-b from-black/40 via-black/10 to-transparent">
                <button 
                  onClick={() => router.back()}
                  className="p-3 bg-surface-lowest/90 backdrop-blur-md rounded-full shadow-md active:scale-95 transition-all text-text-primary"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <button 
                  onClick={() => setIsLiked(!isLiked)}
                  className="p-3 bg-surface-lowest/90 backdrop-blur-md rounded-full shadow-md active:scale-95 transition-all text-text-primary"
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
              <div className={`absolute top-6 left-6 px-4 py-1.5 rounded-full text-xs font-bold shadow-md hidden md:block ${CONDITION_COLORS[condition] || 'bg-brand-600 text-white'}`}>
                {condition}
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
                  {listing.category}
                </span>
                
                <div className="flex items-center gap-1.5 px-3 py-1 bg-surface-subtle rounded-full text-text-primary">
                  <Star className="w-4 h-4 fill-trust-gold text-trust-gold" />
                  <span className="font-bold">{(listing.stores as any)?.store_rating ? (listing.stores as any).store_rating.toFixed(1) : '5.0'}</span>
                  <span className="text-text-muted font-normal">(12 Reviews)</span>
                </div>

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
                  {listing.location ? (
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                        [listing.location, listing.city, listing.state].filter(Boolean).join(', ')
                      )}`}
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
              <div className="flex flex-wrap gap-3 py-5 border-y border-border-subtle/40">
                <div className="flex items-center gap-2 bg-surface-subtle px-4 py-2 rounded-full text-label-md font-semibold text-text-primary">
                  <ShieldCheck className="w-4 h-4 text-trust-gold fill-trust-gold/15" />
                  <span>Verified Elite Listing</span>
                </div>
                <div className="flex items-center gap-2 bg-surface-subtle px-4 py-2 rounded-full text-label-md font-semibold text-text-primary">
                  <ShieldCheck className="w-4 h-4 text-brand-primary fill-brand-primary/10" />
                  <span>Damage Protection Available</span>
                </div>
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
                  listing.stores?.store_name?.[0] || 'O'
                )}
                {/* Verified Owner Bubble */}
                <div className="absolute -bottom-1 -right-1 bg-trust-gold text-white p-1 rounded-full border-2 border-surface-lowest shadow-sm">
                  <ShieldCheck className="w-3.5 h-3.5 fill-white text-trust-gold" />
                </div>
              </div>

              {/* Owner text credentials */}
              <div className="flex-1 flex flex-col justify-center text-center sm:text-left gap-1">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-center sm:justify-start">
                  <h3 className="text-body-lg font-bold text-text-primary leading-tight">
                    {listing.stores?.store_name || 'Verified Owner'}
                  </h3>
                  <span className="inline-flex self-center items-center gap-1 px-3 py-1 bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400 text-[10px] font-extrabold rounded-full uppercase tracking-wider">
                    Elite Provider
                  </span>
                </div>
                <p className="text-caption font-semibold text-black dark:text-slate-400 mt-1">
                  🛡️ Typically responds within an hour • 4.9 <Star className="w-3 h-3 fill-trust-gold text-trust-gold inline align-middle mb-0.5" />
                </p>
                <p className="text-xs text-black dark:text-slate-400 mt-0.5">Trusted member since 2024 · Verified KYC</p>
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
                  href={listing.owner_id ? `/stores/${listing.owner_id}` : (listing.stores?.id ? `/stores/${listing.stores.id}` : '/stores')} 
                  className="flex-1 sm:flex-initial px-6 py-3.5 bg-surface-subtle hover:bg-brand-50 text-text-primary text-sm font-bold rounded-full transition-all active:scale-95 text-center"
                >
                  Store
                </Link>
              </div>
            </div>

            {/* Dynamic "What's Included" or Specs Grid */}
            <div className="px-4 sm:px-0 flex flex-col gap-4">
              <h2 className="text-headline-md font-bold text-text-primary">Gear Details</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-2">
                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <Package className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-black dark:text-slate-400 uppercase tracking-wider mb-0.5">Category</p>
                    <p className="font-bold text-text-primary text-sm">{listing.category}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-black dark:text-slate-400 uppercase tracking-wider mb-0.5">Condition</p>
                    <p className="font-bold text-text-primary text-sm">{condition}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-black dark:text-slate-400 uppercase tracking-wider mb-0.5">Security Deposit</p>
                    <p className="font-bold text-text-primary text-sm">{formatCurrency(deposit)}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 rounded-2xl border border-border-subtle/30 bg-surface-lowest shadow-[0_2px_10px_rgba(11,28,48,0.01)] hover:shadow-md transition-shadow">
                  <div className="w-10 h-10 bg-brand-50 dark:bg-brand-950/20 text-brand-primary rounded-xl flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-black dark:text-slate-400 uppercase tracking-wider mb-0.5">Assurance</p>
                    <p className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">Escrow Safe Protection</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Escrow Banner / Protection Alert */}
            <div className="mx-4 sm:mx-0 flex items-start gap-4 p-5 bg-brand-50/50 dark:bg-brand-950/10 rounded-3xl border border-brand-100/30 dark:border-brand-900/20 shadow-sm">
              <ShieldCheck className="w-6 h-6 text-brand-primary flex-shrink-0 mt-0.5" />
              <div className="text-sm text-brand-900 dark:text-brand-300 leading-relaxed font-semibold">
                <strong>GoRentals Secured Escrow Payment</strong> — Your funds are held securely in escrow and only released to the owner after you pick up and verify the gear condition.{" "}
                <button
                  type="button"
                  onClick={() => setShowProtection(true)}
                  className="text-brand-primary dark:text-brand-400 underline font-bold hover:text-brand-hover transition-colors ml-1"
                >
                  Learn about GoRentals Protection
                </button>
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
                    <span className="text-xs text-text-secondary font-medium">₹{deposit.toLocaleString('en-IN')} (Held in escrow, fully refundable)</span>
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

            {/* ─── MOBILE-ONLY: Booking Calendar ─────────────────────────────────
                On mobile the right column is hidden. This inline section gives
                mobile users a visible, scrollable calendar to pick dates.
            ──────────────────────────────────────────────────────────────────── */}
            <div id="booking-calendar-mobile" className="mx-4 sm:mx-0 lg:hidden scroll-mt-6">
              <div className="p-6 sm:p-8 rounded-[2rem] bg-surface-lowest border border-border-subtle/40 shadow-md flex flex-col gap-6">
                {/* Rental Price Header */}
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-text-tertiary font-bold text-[10px] uppercase tracking-widest mb-1">Rental Price</p>
                    <div className="flex items-end gap-1.5">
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

                {/* Availability Calendar */}
                <BookingCalendar
                  blockedRanges={blockedRanges}
                  selectedRange={selectedRange}
                  onSelect={setSelectedRange}
                  disabled={listing.is_available === false}
                />

                {/* Price Breakdown */}
                <div className="space-y-3 pt-4 border-t border-border-subtle/40">
                  <div className="flex justify-between text-sm font-semibold text-text-secondary">
                    <span>{formatCurrency(price)} × {days} day{days > 1 ? 's' : ''}</span>
                    <span className="text-text-primary font-bold">{formatCurrency(subtotal)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold text-text-secondary">
                    <span>Service fee (10%)</span>
                    <span className="text-text-primary font-bold">{formatCurrency(serviceFee)}</span>
                  </div>
                  <div className="flex justify-between items-end pt-3 border-t border-border-subtle/40">
                    <span className="font-bold text-text-primary">Total</span>
                    <span className="text-2xl font-black text-brand-primary">{formatCurrency(total)}</span>
                  </div>
                </div>

                {/* Book CTA */}
                <button
                  onClick={handleBookNow}
                  disabled={listing.is_available === false}
                  className="w-full h-14 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 disabled:grayscale text-white rounded-full font-bold text-base transition-all flex items-center justify-center gap-3 shadow-md shadow-brand-600/10 active:scale-95"
                >
                  <Zap className="w-5 h-5 fill-white" />
                  {(!selectedRange?.from || !selectedRange?.to) ? 'Select Dates to Book' : 'Book Now'}
                </button>

                <button
                  onClick={handleChat}
                  className="w-full py-2 text-brand-primary hover:text-brand-hover font-bold text-sm transition-colors flex items-center justify-center gap-2"
                >
                  <MessageSquare className="w-4 h-4" />
                  Message Owner
                </button>
              </div>
            </div>

          </div>

          {/* ── Right Column: Sticky Booking Widget (Desktop) ──────────────────────────── */}
          <div className="hidden lg:block lg:col-span-4" id="booking-calendar">
            <div className="sticky top-24 p-8 rounded-[2.2rem] bg-surface-lowest border border-border-subtle/40 shadow-[0px_10px_40px_rgba(11,28,48,0.06)] flex flex-col gap-6">
              
              {/* Daily Rate Heading */}
              <div>
                <p className="text-black dark:text-slate-400 font-bold text-[10px] uppercase tracking-widest mb-1.5">Rental Price</p>
                <div className="flex items-end gap-1.5">
                  <span className="text-4xl font-extrabold text-text-primary tracking-tight">{formatCurrency(price)}</span>
                  <span className="text-black dark:text-slate-400 font-bold text-base pb-1">/ day</span>
                </div>
              </div>

              {/* Datepicker Wrapper */}
              <div className="space-y-4 pt-2">
                <BookingCalendar 
                  blockedRanges={blockedRanges}
                  selectedRange={selectedRange}
                  onSelect={setSelectedRange}
                  disabled={listing.is_available === false}
                />
              </div>

              {/* Interactive Price Calculation Breakdown */}
              <div className="space-y-4 pt-6 bg-surface-subtle -mx-8 px-8 py-6 rounded-b-[2.2rem] border-t border-border-subtle/30">
                <div className="flex justify-between text-sm font-semibold text-text-secondary">
                  <span>{formatCurrency(price)} × {days} day{days > 1 ? 's' : ''}</span>
                  <span className="text-text-primary font-bold">{formatCurrency(subtotal)}</span>
                </div>
                
                <div className="flex justify-between text-sm font-semibold text-text-secondary">
                  <span>Platform service fee (10%)</span>
                  <span className="text-text-primary font-bold">{formatCurrency(serviceFee)}</span>
                </div>

                <div className="flex justify-between items-end pt-5 mt-4 border-t border-border-subtle/50">
                  <span className="font-bold text-text-primary">Total amount</span>
                  <span className="text-2xl font-black text-brand-primary">{formatCurrency(total)}</span>
                </div>

                {/* Instant Book CTA */}
                <button 
                  onClick={handleBookNow}
                  disabled={listing.is_available === false}
                  className="w-full mt-4 h-14 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 disabled:grayscale text-white rounded-full font-bold text-md transition-all flex items-center justify-center gap-3 shadow-md shadow-brand-600/10 active:scale-98 group cursor-pointer"
                >
                  <Zap className="w-5 h-5 fill-white group-hover:scale-110 transition-transform" />
                  Book Now
                </button>

                <button 
                  onClick={handleChat}
                  className="w-full py-2 text-brand-primary hover:text-brand-hover font-bold text-sm transition-colors flex items-center justify-center gap-2 group cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 group-hover:scale-110 transition-transform" />
                  Message Owner
                </button>

                {/* Trust badging footer */}
                <div className="flex justify-center items-center gap-4 mt-2 pt-4 border-t border-border-subtle/40 text-[10px] font-bold text-black dark:text-slate-400 uppercase tracking-wider">
                  <div className="flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-trust-gold" />
                    <span>KYC Verified</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <ShieldCheck className="w-4 h-4 text-trust-gold" />
                    <span>Secure Escrow</span>
                  </div>
                </div>

              </div>

            </div>
          </div>

        </main>
      </div>

      {/* Mobile Sticky Booking Action Bar (Footer) */}
      <div className="fixed bottom-0 left-0 right-0 p-4 bg-surface-lowest border-t border-border-subtle/30 shadow-[0_-8px_30px_rgba(11,28,48,0.05)] lg:hidden z-40 flex items-center justify-between safe-bottom">
        <div className="flex flex-col">
          <div className="flex items-baseline gap-1">
             <span className="text-xl font-extrabold text-text-primary">{formatCurrency(price)}</span>
             <span className="text-text-secondary font-bold text-xs">/ day</span>
          </div>
          <button 
            onClick={() => document.getElementById('booking-calendar-mobile')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} 
            className="text-brand-primary text-xs font-bold hover:underline text-left mt-0.5"
          >
            {(!selectedRange?.from || !selectedRange?.to) ? 'Tap to select dates ↓' : `${days} days selected`}
          </button>
        </div>
        
        <button 
          onClick={(!selectedRange?.from || !selectedRange?.to)
            ? () => document.getElementById('booking-calendar-mobile')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            : handleBookNow}
          disabled={listing.is_available === false}
          className="h-12 px-8 bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white rounded-full font-bold transition-all active:scale-95 text-sm shadow-sm cursor-pointer"
        >
          {(!selectedRange?.from || !selectedRange?.to) ? 'Select Dates' : 'Book Now'}
        </button>
      </div>

      {/* Trust Protection Explainer Modal */}
      <ProtectionExplainer isOpen={showProtection} onClose={() => setShowProtection(false)} />
    </div>
  );
}
