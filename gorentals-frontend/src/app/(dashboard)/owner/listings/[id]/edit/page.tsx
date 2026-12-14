'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Image from 'next/image';
import { Typography } from '@/components/ui/Typography';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { ChevronLeft, Loader2, Save, Eye, EyeOff, ImagePlus, Trash2, CheckCircle2, RotateCcw, ShieldCheck, Rocket } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { getListing, mapListingResponse, invalidateListingCache, publishListing, archiveListing, restoreListing, deleteListing } from '@/services/listings';
import { uploadFile } from '@/services/storage';
import { compressImage } from '@/lib/image-compressor';
import { useAuth } from '@/hooks/useAuth';
import type { Listing } from '@/types';
import { CATEGORIES, PERMIT_TYPES, VEHICLE_SUBTYPES } from '@/constants';
import { CATEGORY_SEATING_LIMITS, normalizeLegacyCategory } from '@/lib/validations/vehicleListing';
import { PRICING_CONFIG } from '@/lib/pricing';
import { VerifiedAddressField } from '@/components/maps/VerifiedAddressField';
import { validateVerifiedAddress } from '@/lib/addressValidation';
import type { VerifiedAddress } from '@/types';
import { AvailabilityManager } from '@/components/availability';
import { DrivingOptionsSection, type DrivingOptionData } from '@/components/listing/DrivingOptionsSection';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { invalidateSwrCache } from '@/lib/swrCache';

const CONDITIONS = ['New', 'Like New', 'Good', 'Fair'];

function getListingImagesList(target: Listing | null): string[] {
  if (!target) return [];
  if (Array.isArray(target.images) && target.images.length > 0) return target.images;
  if (Array.isArray(target.listing_images) && target.listing_images.length > 0) {
    return target.listing_images.map((img) => img.image_url).filter(Boolean);
  }
  return [];
}

export default function EditListingPage() {
  const params = useParams();
  const router = useRouter();
  const { user } = useAuth();
  const id = params.id as string;

  const [listing, setListing] = useState<Listing | null>(null);
  const [isLoading, setIsLoading]   = useState(true);
  const [isSaving, setIsSaving]     = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [isLifecycleLoading, setIsLifecycleLoading] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'delete-listing' }
    | { type: 'remove-image'; index: number }
    | null
  >(null);
  const [isConfirmBusy, setIsConfirmBusy] = useState(false);

  const [form, setForm] = useState<{
    title: string;
    description: string;
    category: string;
    subcategory: string;
    pricePerDay: number;
    securityDeposit: number;
    location: string;
    city: string;
    state: string;
    map_url: string;
    latitude: number | null;
    longitude: number | null;
    formatted_address: string;
    place_id: string;
    locality: string;
    postal_code: string;
    landmark: string;
    address_source: string;
    is_address_verified: boolean;
    condition: string;
    isAvailable: boolean;
    offersSelfDrive: boolean;
    offersWithDriver: boolean;
    selfDrivePricePerDay: number | null;
    withDriverPricePerDay: number | null;
    driverNotes: string | null;
    vehicle_subtype: string;
    seating_capacity: number;
    has_ac: boolean;
    driver_option: 'self_drive' | 'with_driver' | 'both';
    unlimited_km: boolean;
    daily_km_limit: string;
    extra_km_rate: string;
    fuel_type: string;
    transmission: string;
    registration_number: string;
    permit_type: string;
  }>({
    title:           '',
    description:     '',
    category:        '',
    subcategory:     '',
    pricePerDay:     0,
    securityDeposit: 0,
    location:        '',
    city:            '',
    state:           '',
    map_url:         '',
    latitude:        null,
    longitude:       null,
    formatted_address: '',
    place_id:        '',
    locality:        '',
    postal_code:     '',
    landmark:        '',
    address_source:  'manual',
    is_address_verified: false,
    condition:       'Good',
    isAvailable:     true,
    offersSelfDrive: true,
    offersWithDriver: false,
    selfDrivePricePerDay: null,
    withDriverPricePerDay: null,
    driverNotes:     null,
    vehicle_subtype: '',
    seating_capacity: 5,
    has_ac:          true,
    driver_option:   'both',
    unlimited_km:    false,
    daily_km_limit:  '300',
    extra_km_rate:   '15',
    fuel_type:       'DIESEL',
    transmission:    'MANUAL',
    registration_number: '',
    permit_type:     'RENT_A_CAB',
  });

  // ── Load listing ──────────────────────────────────────────────
  useEffect(() => {
    const load = async () => {
      try {
        setIsLoading(true);
        const data = await getListing(id);
        if (!data) {
          toast.error('Listing not found or access denied.');
          router.back();
          return;
        }
        setListing(data);
        const cat = String(normalizeLegacyCategory(data.category ?? 'cars') || 'cars') as keyof typeof CATEGORY_SEATING_LIMITS;
        const isCar = cat === 'cars';
        const defaultDriver =
          data.driver_option === 'self_drive' || data.driver_option === 'with_driver' || data.driver_option === 'both'
            ? data.driver_option
            : isCar
            ? 'both'
            : cat === 'bikes'
            ? 'self_drive'
            : 'with_driver';
        const specCondition = typeof data.specifications?.condition === 'string' ? data.specifications.condition : undefined;
        setForm({
          title:           data.title           ?? '',
          description:     data.description     ?? '',
          category:        cat,
          subcategory:     data.subcategory      ?? '',
          pricePerDay:     data.price_per_day    ?? 0,
          securityDeposit: data.security_deposit ?? 0,
          location:        data.location         ?? '',
          city:            data.city             ?? '',
          state:           data.state            ?? '',
          map_url:         data.map_url          ?? '',
          latitude:        data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null,
          longitude:       data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null,
          formatted_address: data.formatted_address ?? '',
          place_id:        data.place_id ?? '',
          locality:        data.locality ?? '',
          postal_code:     data.postal_code ?? '',
          landmark:        data.landmark ?? '',
          address_source:  data.address_source ?? 'manual',
          is_address_verified: data.is_address_verified === true,
          condition:       specCondition ?? (data as Listing & { condition?: string }).condition ?? 'Good',
          isAvailable:     data.is_available     ?? true,
          offersSelfDrive: data.offers_self_drive !== undefined ? Boolean(data.offers_self_drive) : (data.offersSelfDrive !== undefined ? Boolean(data.offersSelfDrive) : isCar),
          offersWithDriver: data.offers_with_driver !== undefined ? Boolean(data.offers_with_driver) : (data.offersWithDriver !== undefined ? Boolean(data.offersWithDriver) : false),
          selfDrivePricePerDay: data.self_drive_price_per_day ?? data.selfDrivePricePerDay ?? (isCar ? data.price_per_day : null),
          withDriverPricePerDay: data.with_driver_price_per_day ?? data.withDriverPricePerDay ?? null,
          driverNotes:     data.driver_notes ?? data.driverNotes ?? null,
          vehicle_subtype: data.vehicle_subtype ?? (VEHICLE_SUBTYPES[cat]?.[0] || ''),
          seating_capacity: data.seating_capacity ?? (CATEGORY_SEATING_LIMITS[cat]?.min || 5),
          has_ac:          data.has_ac !== undefined ? Boolean(data.has_ac) : true,
          driver_option:   defaultDriver,
          unlimited_km:    data.daily_km_limit === null || data.daily_km_limit === undefined,
          daily_km_limit:  data.daily_km_limit !== null && data.daily_km_limit !== undefined ? String(data.daily_km_limit) : '',
          extra_km_rate:   data.extra_km_rate !== null && data.extra_km_rate !== undefined ? String(data.extra_km_rate) : '',
          fuel_type:       data.fuel_type ?? 'DIESEL',
          transmission:    data.transmission ?? 'MANUAL',
          registration_number: data.registration_number ?? '',
          permit_type:     data.permit_type ?? (cat === 'bikes' ? 'RENT_A_MOTORCYCLE' : defaultDriver === 'with_driver' ? 'ALL_INDIA_TOURIST_PERMIT' : 'RENT_A_CAB'),
        });
      } catch {
        toast.error('Could not load listing. Please try again.');
        router.back();
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, [id, router]);

  // ── Handlers ──────────────────────────────────────────────────
  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value, type } = e.target;
    if (name === 'category') {
      const normalizedCat = String(normalizeLegacyCategory(value) || 'cars') as keyof typeof CATEGORY_SEATING_LIMITS;
      const limits = CATEGORY_SEATING_LIMITS[normalizedCat];
      const offersSelfDrive = normalizedCat === 'cars' || normalizedCat === 'bikes' || normalizedCat === 'vans';
      const offersWithDriver = normalizedCat !== 'bikes';
      const driverOption: 'self_drive' | 'with_driver' | 'both' =
        offersSelfDrive && offersWithDriver ? 'both' : offersWithDriver ? 'with_driver' : 'self_drive';
      setForm(prev => {
        const clampedSeating = limits
          ? Math.min(limits.max, Math.max(limits.min, prev.seating_capacity || limits.min))
          : prev.seating_capacity;
        return {
          ...prev,
          category: normalizedCat,
          vehicle_subtype: VEHICLE_SUBTYPES[normalizedCat]?.[0] || '',
          seating_capacity: clampedSeating,
          driver_option: driverOption,
          permit_type:
            normalizedCat === 'bikes'
              ? 'RENT_A_MOTORCYCLE'
              : normalizedCat === 'cars'
              ? 'RENT_A_CAB'
              : 'ALL_INDIA_TOURIST_PERMIT',
          has_ac: normalizedCat === 'bikes' ? false : prev.has_ac,
          offersSelfDrive,
          offersWithDriver,
        };
      });
      return;
    }
    setForm(prev => ({
      ...prev,
      [name]: type === 'number' ? Number(value) : value,
    }));
  };

  const handleDrivingOptionsChange = useCallback((data: DrivingOptionData) => {
    setForm((prev) => ({
      ...prev,
      offersSelfDrive: data.offersSelfDrive,
      offersWithDriver: data.offersWithDriver,
      selfDrivePricePerDay: data.selfDrivePricePerDay,
      withDriverPricePerDay: data.withDriverPricePerDay,
      driverNotes: data.driverNotes || null,
      pricePerDay: data.computedPricePerDay,
      driver_option:
        data.offersSelfDrive && data.offersWithDriver
          ? 'both'
          : data.offersWithDriver
          ? 'with_driver'
          : 'self_drive',
    }));
  }, []);

  const drivingOptionsInitialData = useMemo(
    () => ({
      offersSelfDrive: form.offersSelfDrive,
      offersWithDriver: form.offersWithDriver,
      selfDrivePricePerDay: form.selfDrivePricePerDay,
      withDriverPricePerDay: form.withDriverPricePerDay,
      driverNotes: form.driverNotes,
      pricePerDay: form.pricePerDay,
    }),
    // Only re-seed when listing or category changes so user edits don't churn
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [listing?.id, form.category]
  );

  const handleToggleAvailability = () => {
    setForm(prev => ({ ...prev, isAvailable: !prev.isAvailable }));
  };

  const handleAddressChange = (addr: VerifiedAddress) => {
    setForm(prev => ({
      ...prev,
      location: addr.addressLine,
      city: addr.city,
      state: addr.state,
      map_url: addr.mapUrl || '',
      latitude: addr.lat || null,
      longitude: addr.lng || null,
      formatted_address: addr.formattedAddress,
      place_id: addr.placeId,
      locality: addr.locality,
      postal_code: addr.postalCode,
      landmark: addr.landmark || addr.addressLine2 || '',
      address_source: addr.source,
      is_address_verified: addr.isVerified,
    }));
  };

  const saveListingUpdate = async (submitForVerification: boolean, forceDraft = false) => {
    if (!form.title.trim()) {
      toast.error('Title is required');
      document.getElementById('title')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const isPublishedVerified = Boolean(listing?.is_published && listing?.verification_status === 'VERIFIED');
    const saveAsDraft = forceDraft || (!submitForVerification && !isPublishedVerified);

    const isCar = form.category?.toLowerCase() === 'cars' || form.category?.toLowerCase() === 'car';
    const effectivePrice = isCar
      ? Number(form.selfDrivePricePerDay || form.withDriverPricePerDay || form.pricePerDay || 0)
      : Number(form.pricePerDay || 0);

    if (submitForVerification || !saveAsDraft) {
      if (isCar && !form.offersSelfDrive && !form.offersWithDriver) {
        toast.error('Please enable at least one driving option (Self Drive or With Driver).');
        document.getElementById('driving-options-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      if (effectivePrice <= 0) {
        toast.error('Daily charter rate must be greater than ₹0');
        document.getElementById('pricePerDay')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      const validation = validateVerifiedAddress({
        addressLine: form.location,
        city: form.city,
        state: form.state,
        postalCode: form.postal_code,
        lat: form.latitude || 0,
        lng: form.longitude || 0,
        isVerified: form.is_address_verified,
      }, { requirePostalCode: false, allowManualFallback: false });

      if (!validation.isValid) {
        toast.error(validation.error || 'Please select a verified pickup location from map or suggestions');
        document.getElementById('verified-address-field')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }

    const depositAmount = Number(form.securityDeposit) || 0;
    if (depositAmount < 0) {
      toast.error('Security deposit cannot be negative.');
      document.getElementById('securityDeposit')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    try {
      setIsSaving(true);
      setSaveSuccess(false);

      const currentImages = getListingImagesList(listing);
      const res = await fetch(`/api/owner/listings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          category: normalizeLegacyCategory(form.category),
          vehicle_subtype: form.vehicle_subtype || null,
          seating_capacity: Number(form.seating_capacity) || null,
          has_ac: form.has_ac,
          driver_option: form.driver_option,
          daily_km_limit: form.unlimited_km || !form.daily_km_limit.trim() ? null : Number(form.daily_km_limit),
          extra_km_rate: form.extra_km_rate.trim() ? Number(form.extra_km_rate) : null,
          fuel_type: form.fuel_type || null,
          transmission: form.transmission || null,
          registration_number: form.registration_number.trim() || null,
          permit_type: form.permit_type || 'NOT_APPLICABLE',
          price_per_day: effectivePrice,
          security_deposit: depositAmount,
          offers_self_drive: form.offersSelfDrive,
          offers_with_driver: form.offersWithDriver,
          self_drive_price_per_day: form.selfDrivePricePerDay,
          with_driver_price_per_day: form.withDriverPricePerDay,
          driver_notes: form.driverNotes,
          specifications: { ...(listing?.specifications || {}), condition: form.condition },
          is_available: form.isAvailable,
          location: form.location || null,
          city: form.city || null,
          state: form.state || null,
          map_url: form.map_url || null,
          latitude: form.latitude ?? null,
          longitude: form.longitude ?? null,
          formatted_address: form.formatted_address || null,
          place_id: form.place_id || null,
          locality: form.locality || null,
          postal_code: form.postal_code || null,
          landmark: form.landmark || null,
          address_source: form.address_source || 'manual',
          is_address_verified: form.is_address_verified,
          images: currentImages,
          saveAsDraft,
          submitForVerification,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save changes');
      }

      if (data.listing) {
        const mapped = mapListingResponse(data.listing);
        setListing((prev) => (prev ? { ...prev, ...mapped } : mapped));
      }
      invalidateListingCache(id);
      invalidateSwrCache('owner-listings:');
      setSaveSuccess(true);
      toast.success(
        data.message ||
          (submitForVerification
            ? 'Submitted for verification!'
            : saveAsDraft
            ? 'Draft saved!'
            : 'Changes saved!')
      );
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: any) {
      console.error('[edit-listing] Update failed:', err);
      toast.error(err?.message || 'Failed to save changes');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveListingUpdate(false, false);
  };

  const handlePublishLive = async () => {
    if (!listing) return;
    try {
      setIsLifecycleLoading(true);
      await publishListing(listing.id);
      invalidateSwrCache('owner-listings:');
      setListing((prev) => (prev ? { ...prev, is_published: true, status: 'active', is_bookable: true } : null));
      toast.success('Listing published live!');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to publish listing');
    } finally {
      setIsLifecycleLoading(false);
    }
  };

  const handleToggleOfflineOnline = async () => {
    if (!listing) return;
    setIsLifecycleLoading(true);
    try {
      if (listing.status === 'archived') {
        await restoreListing(listing.id);
        invalidateSwrCache('owner-listings:');
        setListing(prev => prev ? { ...prev, status: 'active', is_bookable: true } : null);
        toast.success(`"${listing.title}" is now active and live for bookings!`);
      } else {
        await archiveListing(listing.id);
        invalidateSwrCache('owner-listings:');
        setListing(prev => prev ? { ...prev, status: 'archived', is_bookable: false } : null);
        toast.success(`"${listing.title}" taken offline. Renters cannot place new bookings.`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update listing status');
    } finally {
      setIsLifecycleLoading(false);
    }
  };

  const handleDeleteListing = () => {
    if (!listing) return;
    setConfirmAction({ type: 'delete-listing' });
  };

  const executeConfirmAction = async () => {
    if (!listing || !confirmAction) return;

    if (confirmAction.type === 'delete-listing') {
      setIsConfirmBusy(true);
      setIsLifecycleLoading(true);
      try {
        await deleteListing(listing.id);
        invalidateSwrCache('owner-listings:');
        toast.success('Listing deleted successfully');
        setConfirmAction(null);
        router.push('/dashboard/listings');
      } catch (err: any) {
        if (err?.code === 'LISTING_HAS_FUTURE_BOOKINGS' || err?.message?.includes('upcoming bookings')) {
          toast.error('Cannot delete: This item has upcoming or ongoing bookings. Turn off new bookings instead.', { duration: 6000 });
        } else {
          toast.error(err?.message || 'Failed to delete listing');
        }
      } finally {
        setIsLifecycleLoading(false);
        setIsConfirmBusy(false);
      }
      return;
    }

    if (confirmAction.type === 'remove-image') {
      setIsConfirmBusy(true);
      try {
        const newImages = getListingImagesList(listing).filter((_, idx) => idx !== confirmAction.index);
        const res = await fetch(`/api/owner/listings/${listing.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ images: newImages, submitForVerification: false }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) {
          toast.error(data.message || 'Failed to remove image');
        } else {
          const nextListing = data.listing ? mapListingResponse(data.listing) : { ...listing, images: newImages };
          setListing((prev) => (prev ? { ...prev, ...nextListing } : nextListing));
          invalidateListingCache(listing.id);
          invalidateSwrCache('owner-listings:');
          toast.success('Image removed');
          setConfirmAction(null);
        }
      } catch (err: any) {
        toast.error(err?.message || 'Failed to remove image');
      } finally {
        setIsConfirmBusy(false);
      }
    }
  };

  // ── Loading state ─────────────────────────────────────────────
  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-muted-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading listing editor...</p>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">

      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="secondary" size="sm" onClick={() => router.back()}>
          <ChevronLeft size={18} />
          Back
        </Button>
        <div className="flex-1 min-w-0">
          <Typography variant="h1" className="text-2xl sm:text-3xl font-black text-foreground truncate">
            Edit Listing
          </Typography>
          {listing && (
            <Typography variant="body-xs" className="text-muted-foreground mt-0.5 truncate">
              ID: {id}
            </Typography>
          )}
        </div>
        <Badge variant={listing?.is_published ? 'success' : 'warning'} size="sm">
          {listing?.is_published ? 'Published' : 'Draft'}
        </Badge>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-6">

        {/* Verification Lifecycle Banner */}
        <Card className="p-4 border-l-4 border-l-amber-500 bg-amber-500/5">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="text-xs text-text-secondary leading-relaxed">
              <span className="font-bold text-text-primary block">
                {listing?.verification_status === 'VERIFIED'
                  ? 'Verified — Ready to Publish'
                  : listing?.verification_status === 'PENDING'
                  ? 'In Verification — Under Compliance Review'
                  : listing?.verification_status === 'REJECTED'
                  ? 'Verification Rejected — Action Required'
                  : 'Unsubmitted Draft — Complete & Submit for Verification'}
              </span>
              {listing?.verification_status === 'VERIFIED'
                ? 'Your vehicle documents are verified. You can publish this listing live anytime.'
                : listing?.verification_status === 'PENDING'
                ? 'Our compliance team is reviewing your vehicle details and permit information.'
                : 'Complete the vehicle specifications, commercial registration, and permit details below, then click Submit for Verification.'}
            </div>
          </div>
        </Card>

        {/* Core Details */}
        <Card className="p-6 space-y-6">
          <Typography variant="h4" className="text-foreground border-b border-border pb-3">
            Core Details
          </Typography>

          <div className="space-y-2">
            <label htmlFor="title" className="text-sm font-semibold text-foreground/80">
              Title <span className="text-destructive">*</span>
            </label>
            <Input
              id="title"
              name="title"
              value={form.title}
              onChange={handleChange}
              placeholder="e.g. Toyota Innova Crysta (7-Seater)"
              required
            />
          </div>

          <div className="space-y-2">
            <label htmlFor="description" className="text-sm font-semibold text-foreground/80">Description</label>
            <textarea
              id="description"
              name="description"
              value={form.description}
              onChange={handleChange}
              rows={4}
              placeholder="Describe your vehicle — condition, features included, any usage notes..."
              className="w-full px-4 py-3 rounded-xl border border-border bg-background text-foreground text-sm placeholder:text-muted-foreground resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label htmlFor="category" className="text-sm font-semibold text-foreground/80">Category</label>
              <select
                id="category"
                name="category"
                value={form.category}
                onChange={handleChange}
                className="w-full h-11 px-4 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 transition"
              >
                <option value="">Select category</option>
                {CATEGORIES.map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
                {form.category && !CATEGORIES.some(c => c.value === form.category) && (
                  <option key={form.category} value={form.category} disabled>
                    {form.category.charAt(0).toUpperCase() + form.category.slice(1)} (Legacy - Please change)
                  </option>
                )}
              </select>
            </div>

            <div className="space-y-2">
              <label htmlFor="condition" className="text-sm font-semibold text-foreground/80">Condition</label>
              <select
                id="condition"
                name="condition"
                value={form.condition}
                onChange={handleChange}
                className="w-full h-11 px-4 rounded-xl border border-border bg-background text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/30 transition"
              >
                {CONDITIONS.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
        </Card>

        {/* Vehicle Compliance & Fleet Specs */}
        <Card className="p-6 space-y-6">
          <Typography variant="h4" className="text-foreground border-b border-border pb-3">
            Vehicle Compliance &amp; Fleet Specs
          </Typography>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Seating Capacity</label>
              <Input
                type="number"
                min={1}
                max={60}
                value={form.seating_capacity}
                onChange={(e) => setForm((prev) => ({ ...prev, seating_capacity: Number(e.target.value) }))}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Driver Option</label>
              <select
                value={form.driver_option}
                onChange={(e) => {
                  const val = e.target.value as 'self_drive' | 'with_driver' | 'both';
                  setForm((prev) => {
                    let permit = prev.permit_type;
                    if ((prev.category === 'cars' || prev.category === 'vans') && (val === 'self_drive' || val === 'both')) {
                      if (permit !== 'RENT_A_CAB' && permit !== 'NOT_APPLICABLE') permit = 'RENT_A_CAB';
                    } else if (val === 'with_driver') {
                      if (!['ALL_INDIA_TOURIST_PERMIT', 'CONTRACT_CARRIAGE', 'STATE_PERMIT'].includes(permit)) {
                        permit = 'ALL_INDIA_TOURIST_PERMIT';
                      }
                    }
                    return { ...prev, driver_option: val, permit_type: permit };
                  });
                }}
                className="w-full h-11 px-4 rounded-xl border border-border bg-background text-foreground text-sm"
              >
                <option value="with_driver">With Driver (Commercial Chauffeur)</option>
                <option value="self_drive">Self Drive Only</option>
                <option value="both">Both Available</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Air Conditioning</label>
              <select
                value={form.has_ac ? 'true' : 'false'}
                onChange={(e) => setForm((prev) => ({ ...prev, has_ac: e.target.value === 'true' }))}
                className="w-full h-11 px-4 rounded-xl border border-border bg-background text-foreground text-sm"
              >
                <option value="true">AC</option>
                <option value="false">Non-AC</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Commercial Registration Number</label>
              <Input
                value={form.registration_number}
                onChange={(e) => setForm((prev) => ({ ...prev, registration_number: e.target.value.toUpperCase() }))}
                placeholder="e.g. TS09UB1234"
                className="uppercase font-mono"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Tourist Permit Scheme</label>
              <select
                value={form.permit_type}
                onChange={(e) => setForm((prev) => ({ ...prev, permit_type: e.target.value }))}
                className="w-full h-11 px-4 rounded-xl border border-border bg-background text-foreground text-sm"
              >
                {PERMIT_TYPES.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Daily KM Limit</label>
              <Input
                type="number"
                min={0}
                disabled={form.unlimited_km}
                value={form.unlimited_km ? '' : form.daily_km_limit}
                onChange={(e) => setForm((prev) => ({ ...prev, daily_km_limit: e.target.value }))}
                placeholder={form.unlimited_km ? 'Unlimited KM' : 'e.g. 300'}
              />
              <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.unlimited_km}
                  onChange={(e) => setForm((prev) => ({ ...prev, unlimited_km: e.target.checked }))}
                />
                Unlimited KM
              </label>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-foreground/80">Extra KM Rate (₹/km)</label>
              <Input
                type="number"
                min={0}
                value={form.extra_km_rate}
                onChange={(e) => setForm((prev) => ({ ...prev, extra_km_rate: e.target.value }))}
                placeholder="e.g. 15 (0 if none)"
              />
            </div>
          </div>
        </Card>

        {/* Pricing */}
        <Card className="p-6 space-y-6">
          <Typography variant="h4" className="text-foreground border-b border-border pb-3">
            Pricing & Deposit
          </Typography>

          {form.category?.toLowerCase() === 'cars' || form.category?.toLowerCase() === 'car' ? (
            <div id="driving-options-section" className="space-y-6">
              <DrivingOptionsSection
                key={`${listing?.id}-${form.category}`}
                initialData={drivingOptionsInitialData}
                onChange={handleDrivingOptionsChange}
              />

              <div className="space-y-2">
                <label htmlFor="securityDeposit" className="text-sm font-semibold text-foreground/80">
                  Security deposit (₹)
                </label>
                <Input
                  id="securityDeposit"
                  type="number"
                  name="securityDeposit"
                  value={form.securityDeposit}
                  onChange={handleChange}
                  min={0}
                  placeholder="0"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="pricePerDay" className="text-sm font-semibold text-foreground/80">
                  Price per day (₹) <span className="text-destructive">*</span>
                </label>
                <Input
                  id="pricePerDay"
                  type="number"
                  name="pricePerDay"
                  value={form.pricePerDay}
                  onChange={handleChange}
                  min={1}
                  placeholder="500"
                  required
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="securityDeposit" className="text-sm font-semibold text-foreground/80">
                  Security deposit (₹)
                </label>
                <Input
                  id="securityDeposit"
                  type="number"
                  name="securityDeposit"
                  value={form.securityDeposit}
                  onChange={handleChange}
                  min={0}
                  placeholder="0"
                />
              </div>
            </div>
          )}

          {form.pricePerDay > 0 && (
            <div className="p-4 rounded-xl bg-primary/5 border border-primary/10 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">Earnings estimate: </span>
              ₹{(form.pricePerDay * (1 - PRICING_CONFIG.OWNER_COMMISSION)).toLocaleString('en-IN')}/day after {(PRICING_CONFIG.OWNER_COMMISSION * 100).toFixed(0)}% owner commission
            </div>
          )}
        </Card>

        {/* Location */}
        <Card id="verified-address-field" className="p-6 space-y-6">
          <Typography variant="h4" className="text-foreground border-b border-border pb-3">
            Pickup Location
          </Typography>

          <VerifiedAddressField
            value={{
              addressLine: form.location,
              city: form.city,
              state: form.state,
              postalCode: form.postal_code,
              mapUrl: form.map_url,
              lat: form.latitude || 0,
              lng: form.longitude || 0,
              formattedAddress: form.formatted_address,
              placeId: form.place_id,
              locality: form.locality,
              landmark: form.landmark,
              source: (form.address_source as any) || 'manual',
              isVerified: form.is_address_verified,
            }}
            onChange={handleAddressChange}
            showDetectLocation={true}
            alwaysShowDetect={true}
            addressLabel="Pickup Locality / Neighbourhood *"
            addressPlaceholder="e.g. Hitec City, Madhapur, Indiranagar"
          />
        </Card>

        {/* Availability */}
        <Card className="p-6">
          <div className="flex items-center justify-between">
            <div>
              <Typography variant="h4" className="text-foreground">Availability</Typography>
              <Typography variant="body-sm" className="text-muted-foreground mt-1">
                {form.isAvailable
                  ? 'Renters can currently book this item.'
                  : 'This item is hidden from search and cannot be booked.'}
              </Typography>
            </div>
            <button
              type="button"
              onClick={handleToggleAvailability}
              aria-label="Toggle listing availability"
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold min-h-[44px] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                form.isAvailable
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400 hover:bg-emerald-200'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 hover:bg-slate-200'
              }`}
            >
              {form.isAvailable ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              {form.isAvailable ? 'Available' : 'Hidden'}
            </button>
          </div>
        </Card>

        {/* Date Blocker Calendar */}
        <div className="pt-2">
          <AvailabilityManager
            initialListingId={id}
            listings={
              listing
                ? [
                    {
                      id,
                      title: form.title || listing.title,
                      is_published: listing.is_published,
                      price_per_day: form.pricePerDay || listing.price_per_day,
                      images: listing.images,
                      is_available: form.isAvailable,
                    },
                  ]
                : undefined
            }
          />
        </div>

        {/* Images — interactive manager (LST-01) */}
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <Typography variant="h4" className="text-foreground">
              Images ({getListingImagesList(listing).length})
            </Typography>
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-primary/10 text-brand-primary text-xs font-bold hover:bg-brand-primary/20 transition">
              <ImagePlus className="w-4 h-4" />
              Add Photos
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={async (e) => {
                  const files = Array.from(e.target.files || []);
                  if (files.length === 0 || !listing) return;
                  if (!user?.id) {
                    toast.error('Please sign in again to upload photos');
                    e.target.value = '';
                    return;
                  }
                  const uploadedUrls: string[] = [];
                  for (const file of files) {
                    try {
                      if (file.size > 5 * 1024 * 1024) {
                        toast.error(`${file.name} exceeds 5MB limit`);
                        continue;
                      }
                      const compressedFile = await compressImage(file);
                      const ext =
                        compressedFile.type === 'image/png'
                          ? 'png'
                          : compressedFile.type === 'image/webp'
                          ? 'webp'
                          : compressedFile.type === 'image/gif'
                          ? 'gif'
                          : 'jpg';
                      const path = `listings/${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
                      const publicUrl = await uploadFile(compressedFile, 'listing-images', path, { type: 'image' });
                      if (publicUrl) uploadedUrls.push(publicUrl);
                    } catch (err: any) {
                      toast.error(err?.message || `Failed to upload ${file.name}`);
                    }
                  }
                  try {
                    if (uploadedUrls.length > 0) {
                      const newImages = [...getListingImagesList(listing), ...uploadedUrls];
                      const res = await fetch(`/api/owner/listings/${listing.id}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ images: newImages, submitForVerification: false }),
                      });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok || !data.success) {
                        toast.error(data.message || 'Failed to save image changes');
                      } else {
                        const nextListing = data.listing ? mapListingResponse(data.listing) : { ...listing, images: newImages };
                        setListing((prev) => (prev ? { ...prev, ...nextListing } : nextListing));
                        invalidateListingCache(listing.id);
                        invalidateSwrCache('owner-listings:');
                        toast.success(`${uploadedUrls.length} image(s) added`);
                      }
                    }
                  } catch (err: any) {
                    toast.error(err?.message || 'Failed to save image changes');
                  } finally {
                    e.target.value = '';
                  }
                }}
              />
            </label>
          </div>

          {getListingImagesList(listing).length > 0 ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {getListingImagesList(listing).map((url, i) => (
                <div key={i} className="relative aspect-square rounded-xl overflow-hidden bg-muted group border border-border">
                  <Image src={url} alt={`Image ${i + 1}`} fill sizes="120px" className="object-cover" />
                  {i === 0 && (
                    <span className="absolute top-1 left-1 text-xs font-bold bg-black/60 text-white px-1.5 py-0.5 rounded uppercase tracking-wide z-10">
                      Primary
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Remove image"
                    onClick={() => {
                      if (!listing) return;
                      setConfirmAction({ type: 'remove-image', index: i });
                    }}
                    className="absolute top-1 right-1 p-2 bg-red-500/80 hover:bg-red-600 text-white rounded-lg opacity-0 group-hover:opacity-100 transition-opacity min-h-[44px] min-w-[44px] flex items-center justify-center z-10 focus:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-8 gap-3 text-muted-foreground border-2 border-dashed border-border rounded-xl">
              <ImagePlus className="w-8 h-8" />
              <p className="text-sm font-medium">No images uploaded yet</p>
              <p className="text-xs">Click "Add Photos" above to upload images</p>
            </div>
          )}
        </Card>

        {/* Listing Availability & Lifecycle Management */}
        <Card className="p-6 space-y-5 border border-border-subtle bg-surface-lowest dark:bg-surface-subtle rounded-2xl shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border-subtle pb-4">
            <div>
              <Typography variant="h4" className="font-bold text-text-primary">
                Listing Availability & Lifecycle
              </Typography>
              <p className="text-xs text-text-secondary mt-0.5">
                Control whether renters can discover and book this item, or safely retire it from inventory.
              </p>
            </div>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <Badge
                variant={listing?.status === 'archived' ? 'neutral' : (listing?.is_published ? 'success' : 'warning')}
                size="md"
              >
                {listing?.status === 'archived' ? 'OFFLINE / PAUSED' : (listing?.is_published ? 'LIVE / PUBLISHED' : 'DRAFT')}
              </Badge>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-1">
            <div className="space-y-1">
              <p className="text-xs font-bold text-text-primary">
                {listing?.status === 'archived' ? 'Listing is Offline' : 'Listing is Live'}
              </p>
              <p className="text-xs text-text-secondary max-w-md">
                {listing?.status === 'archived'
                  ? 'This item is hidden from renter searches and categories. Existing bookings remain intact.'
                  : 'Renters can search and book this item. Turning it off pauses new bookings.'}
              </p>
            </div>

            {listing?.status === 'archived' ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleToggleOfflineOnline}
                disabled={isLifecycleLoading}
                className="text-emerald-600 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 shrink-0 min-h-[42px]"
              >
                {isLifecycleLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <RotateCcw className="w-4 h-4 mr-1.5" />}
                <span>Turn On Bookings (Go Live)</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={handleToggleOfflineOnline}
                disabled={isLifecycleLoading}
                className="text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 min-h-[42px]"
              >
                {isLifecycleLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <EyeOff className="w-4 h-4 mr-1.5" />}
                <span>Turn Off Bookings (Go Offline)</span>
              </Button>
            )}
          </div>

          <div className="border-t border-border-subtle pt-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-bold text-status-danger-text">Delete Listing</p>
              <p className="text-xs text-text-secondary max-w-md">
                Permanently retire this listing from inventory. Deletion is automatically guarded and blocked if active or future bookings exist.
              </p>
            </div>

            <Button
              type="button"
              variant="danger"
              onClick={handleDeleteListing}
              disabled={isLifecycleLoading}
              className="shrink-0 min-h-[42px]"
            >
              {isLifecycleLoading ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Trash2 className="w-4 h-4 mr-1.5" />}
              <span>Delete Listing</span>
            </Button>
          </div>
        </Card>

        {/* Save & Verification Actions */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <Button type="button" variant="secondary" onClick={() => router.back()}>
            Cancel
          </Button>
          <div className="flex flex-wrap items-center gap-3">
            {listing?.is_published && listing?.verification_status === 'VERIFIED' ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSaving || isLifecycleLoading}
                  onClick={() => saveListingUpdate(false, true)}
                  className="min-w-[130px]"
                >
                  <EyeOff className="w-4 h-4" /> Move to Draft
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={isSaving || isLifecycleLoading}
                  className="min-w-[140px]"
                >
                  {isSaving ? (
                    <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</>
                  ) : saveSuccess ? (
                    <><CheckCircle2 className="w-4 h-4" /> Saved!</>
                  ) : (
                    <><Save className="w-4 h-4" /> Save Changes</>
                  )}
                </Button>
              </>
            ) : (
              <Button
                type="submit"
                variant="outline"
                disabled={isSaving || isLifecycleLoading}
                className="min-w-[130px]"
              >
                {isSaving ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Saving...</>
                ) : saveSuccess ? (
                  <><CheckCircle2 className="w-4 h-4" /> Saved!</>
                ) : (
                  <><Save className="w-4 h-4" /> Save Draft</>
                )}
              </Button>
            )}

            {listing?.verification_status === 'VERIFIED' ? (
              !listing?.is_published && (
                <Button
                  type="button"
                  disabled={isLifecycleLoading || isSaving}
                  onClick={handlePublishLive}
                  className="min-w-[160px]"
                >
                  {isLifecycleLoading ? (
                    <><Loader2 className="w-4 h-4 animate-spin" /> Publishing...</>
                  ) : (
                    <><Rocket className="w-4 h-4" /> Publish Live</>
                  )}
                </Button>
              )
            ) : listing?.verification_status === 'PENDING' ? (
              <Button type="button" disabled variant="secondary" className="min-w-[160px] opacity-80">
                <ShieldCheck className="w-4 h-4" /> Awaiting Review
              </Button>
            ) : (
              <Button
                type="button"
                disabled={isSaving || isLifecycleLoading}
                onClick={() => saveListingUpdate(true)}
                className="min-w-[180px]"
              >
                {isSaving ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> Submitting...</>
                ) : (
                  <><ShieldCheck className="w-4 h-4" /> {listing?.verification_status === 'REJECTED' ? 'Resubmit for Verification' : 'Submit for Verification'}</>
                )}
              </Button>
            )}
          </div>
        </div>

      </form>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open) setConfirmAction(null);
        }}
        title={
          confirmAction?.type === 'remove-image'
            ? 'Remove Photo?'
            : 'Delete Vehicle Listing?'
        }
        description={
          confirmAction?.type === 'remove-image'
            ? 'This photo will be removed from your vehicle listing gallery.'
            : `Are you sure you want to permanently delete "${listing?.title || 'this listing'}"? This cannot be undone.`
        }
        confirmLabel={confirmAction?.type === 'remove-image' ? 'Remove Photo' : 'Delete Listing'}
        variant="destructive"
        loading={isConfirmBusy}
        onConfirm={executeConfirmAction}
      />
    </div>
  );
}
