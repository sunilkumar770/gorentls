"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { CATEGORIES } from "@/constants";
import { createListing } from "@/services/listings";
import { compressImage } from "@/lib/image-compressor";
import {
  Camera, ImagePlus, Loader2, MapPin, CheckCircle2,
  Package, Tag, ArrowRight, ArrowLeft, AlertCircle, Building2,
  ShieldCheck, AlertTriangle, FileText
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { VerifiedAddressField } from "@/components/maps/VerifiedAddressField";
import { validateVerifiedAddress } from "@/lib/addressValidation";
import type { VerifiedAddress } from "@/types";
import { uploadFile } from "@/services/storage";
import { PageContainer } from "@/components/layout/PageContainer";
import { KYCStatusBadge } from "@/components/owner/KYCStatusBadge";
import { Button } from "@/components/ui/Button";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics";
import { DrivingOptionsSection } from "@/components/listing/DrivingOptionsSection";

// ─── STEP INDICATOR ────────────────────────────────────────────
function StepIcon({ stepId, current }: { stepId: number; current: number }) {
  if (current > stepId) return <CheckCircle2 className="w-5 h-5 text-[var(--primary)]" />;
  return (
    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-bold
      ${current === stepId ? "bg-[var(--primary)] text-white" : "bg-[var(--border)] text-[var(--text-muted)]"}`}>
      {stepId}
    </span>
  );
}

// ─── MEMORY-SAFE IMAGE PREVIEW ─────────────────────────────────
// FIX: replaces inline URL.createObjectURL which leaked blob URLs on every render
function ImagePreview({ file, index, onRemove }: { file: File; index: number; onRemove: (i: number) => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
     
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl); // cleanup on unmount
  }, [file]);
  return (
    <div className="relative aspect-video rounded-[var(--r-md)] overflow-hidden bg-[var(--bg)] ring-1 ring-[var(--border)] shadow-sm group">
      {url && <img src={url} alt={`Preview ${index + 1}`} className="object-cover w-full h-full" />}
      <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center backdrop-blur-sm">
        <button type="button" onClick={() => onRemove(index)}
          aria-label={`Remove image ${index + 1}`}
          className="w-8 h-8 bg-black/60 rounded-full flex items-center justify-center text-white hover:bg-red-500 transition-colors shadow-sm">
          ×
        </button>
      </div>
    </div>
  );
}

// ─── HELPERS ───────────────────────────────────────────────────
const getCatIcon = (val: string) => CATEGORIES.find((c) => c.value === val)?.icon ?? "📦";

type FormData = {
  title: string; description: string; category: string; type: string;
  pricePerDay: string; securityDeposit: string; location: string; city: string; state: string;
  pincode: string; map_url: string; latitude: number | null; longitude: number | null;
  formatted_address: string; place_id: string; locality: string; postal_code: string;
  landmark: string; address_source: string; is_address_verified: boolean;
  offersSelfDrive?: boolean;
  offersWithDriver?: boolean;
  selfDrivePricePerDay?: number | null;
  withDriverPricePerDay?: number | null;
  driverNotes?: string | null;
};

const INITIAL_FORM: FormData = {
  title: "", description: "", category: CATEGORIES[0].value as string, type: "",
  pricePerDay: "", securityDeposit: "", location: "", city: "", state: "",
  pincode: "", map_url: "", latitude: null, longitude: null,
  formatted_address: "", place_id: "", locality: "", postal_code: "",
  landmark: "", address_source: "manual", is_address_verified: false,
  offersSelfDrive: true,
  offersWithDriver: false,
  selfDrivePricePerDay: null,
  withDriverPricePerDay: null,
  driverNotes: null,
};

const STEPS = [
  { id: 1, label: "Details", Icon: Package },
  { id: 2, label: "Location", Icon: MapPin },
  { id: 3, label: "Photos", Icon: Camera },
  { id: 4, label: "Pricing", Icon: Tag },
] as const;

const TOTAL = STEPS.length;

interface ListingPublishGuardProps {
  isVerified: boolean;
  isSubmitting: boolean;
  onSaveDraftAction: () => Promise<void>;
  onPublishLiveAction: () => Promise<void>;
}

export function ListingPublishGuard({ isVerified, isSubmitting, onSaveDraftAction, onPublishLiveAction }: ListingPublishGuardProps) {
  return (
    <div className="bg-surface-lowest border border-border-subtle/50 rounded-[2rem] p-6 md:p-8 shadow-sm space-y-6 max-w-3xl mx-auto">
      <div className="flex flex-col sm:flex-row items-start gap-4 pb-4 border-b border-border-subtle/40">
        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border shadow-sm ${
          isVerified 
            ? 'bg-status-success-bg border-status-success-border/30 text-status-success-text' 
            : 'bg-status-warn-bg border-status-warning-border/30 text-status-warn-text'
        }`}>
          {isVerified ? <ShieldCheck className="w-6 h-6" /> : <AlertTriangle className="w-6 h-6" />}
        </div>
        <div className="space-y-1">
          <h3 className="text-lg font-black text-text-primary tracking-tight">Final Step: Content Visibility Guard</h3>
          <p className="text-xs font-medium text-text-secondary leading-relaxed">
            {isVerified 
              ? 'Your identity verification profile is completely approved. This item will automatically publish to the public marketplace directory upon saving.' 
              : 'Your verification documents are currently pending review. You are allowed to save full configurations as drafts, but listing status activation requires an approved KYC status.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={onSaveDraftAction}
          disabled={isSubmitting}
          className="h-12 bg-surface-subtle hover:bg-surface-hover disabled:opacity-50 border border-border-subtle text-text-primary rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
        >
          <FileText className="w-4 h-4 text-text-secondary" />
          <span>Save Item as Draft</span>
        </button>

        <button
          type="button"
          onClick={onPublishLiveAction}
          disabled={isSubmitting || !isVerified}
          className={`h-12 rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-[0.98] ${
            isVerified 
              ? 'bg-brand-primary text-white hover:bg-brand-hover shadow-lg shadow-brand-500/10' 
              : 'bg-surface-base border border-border-subtle text-text-muted cursor-not-allowed'
          }`}
        >
          <span>Publish Gear Live</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </button>
      </div>
    </div>
  );
}

// ─── MAIN COMPONENT ────────────────────────────────────────────
export default function CreateListingWizard() {
  const { user } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  const [form, setForm] = useState<FormData>(INITIAL_FORM);
  const [addressError, setAddressError] = useState<string | null>(null);

  const isOwner = user?.userType === "OWNER" || user?.userType === "ADMIN" || user?.role === "OWNER" || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isKycApproved = user?.kycStatus === "APPROVED" || user?.role === "ADMIN" || user?.userType === "ADMIN";

  useEffect(() => {
    if (user && !isOwner) {
      router.replace("/dashboard");
    }
  }, [user, isOwner, router]);

  if (!isOwner) return null;



  const updateForm = (updates: Partial<FormData>) => setForm((prev) => ({ ...prev, ...updates }));
  const updateAddress = (addr: VerifiedAddress) => {
    setAddressError(null); // Clear error whenever address changes
    setForm((prev) => ({
      ...prev,
      location: addr.addressLine,
      city: addr.city,
      state: addr.state,
      pincode: addr.postalCode,
      map_url: addr.mapUrl || "",
      latitude: addr.lat || null,
      longitude: addr.lng || null,
      formatted_address: addr.formattedAddress,
      place_id: addr.placeId,
      locality: addr.locality,
      postal_code: addr.postalCode,
      landmark: addr.landmark || addr.addressLine2 || "",
      address_source: addr.source,
      is_address_verified: addr.isVerified,
    }));
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const picked = Array.from(e.target.files).slice(0, 5 - images.length);
    setImages((prev) => [...prev, ...picked]);
  };

  const removeImage = (i: number) => setImages((prev) => prev.filter((_, idx) => idx !== i));

  const uploadImages = async (): Promise<string[]> => {
    const urls: string[] = [];
    for (const file of images) {
      try {
        // Compress the image file in the browser first
        const compressedFile = await compressImage(file);
        
        if (compressedFile.size > 5 * 1024 * 1024) {
          toast.error(`Image ${file.name} exceeds 5MB limit.`);
          continue;
        }

        const rawName = file.name.replace(/\.[^/.]+$/, "");
        const fileName = `listing-${Date.now()}-${rawName}.jpg`;
        const url = await uploadFile(compressedFile, "listing-images", fileName);
        urls.push(url);
      } catch (err) {
        console.error("Failed to upload image:", file.name, err);
        toast.error(`Failed to upload ${file.name}`);
      }
    }
    return urls;
  };

  const handleNextStep = () => {
    if (step === 1) {
      if (!form.title.trim()) { toast.error("Item name is required"); return; }
      if (!form.description.trim()) { toast.error("Description is required"); return; }
    } else if (step === 2) {
      const validation = validateVerifiedAddress({
        addressLine: form.location,
        city: form.city,
        state: form.state,
        postalCode: form.pincode,
        lat: form.latitude || 0,
        lng: form.longitude || 0,
        isVerified: form.is_address_verified,
      }, { requirePostalCode: false, requireVerification: true, allowManualFallback: false });

      if (!validation.isValid) {
        const errMsg = validation.error || "Please select a verified pickup location using the map, autocomplete, or 📍 Detect My Location button.";
        setAddressError(errMsg);
        toast.error(errMsg);
        return;
      }
      setAddressError(null);
    } else if (step === 3) {
      if (images.length === 0) { toast.error("Please upload at least one image"); return; }
    }
    setStep((s) => Math.min(s + 1, TOTAL));
  };

  const CATEGORY_PLACEHOLDERS: Record<string, string> = {
    cars: "https://images.unsplash.com/photo-1533473359331-0135ef1b58bf?w=900&q=80",
    bikes: "https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=900&q=80",
    cameras: "https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=900&q=80",
    events: "https://images.unsplash.com/photo-1511795409834-ef04bbd61622?w=900&q=80",
  };

  const handleSubmit = async (isDraft: boolean = false) => {
    if (images.length > 5) { toast.error("Maximum 5 images allowed."); return; }
    const depositAmount = form.securityDeposit ? Number(form.securityDeposit) : 0;
    if (form.category?.toLowerCase() === 'cameras' && depositAmount <= 0) {
      toast.error("Camera listings require a security deposit greater than ₹0 when damage protection is active.");
      return;
    }

    const isCar = form.category?.toLowerCase() === 'cars' || form.category?.toLowerCase() === 'car';
    if (isCar) {
      if (!form.offersSelfDrive && !form.offersWithDriver) {
        toast.error("Please enable at least one driving option (Self Drive or With Driver).");
        return;
      }
      if (form.offersSelfDrive && (!form.selfDrivePricePerDay || form.selfDrivePricePerDay <= 0)) {
        toast.error("Self drive daily rate must be greater than ₹0");
        return;
      }
      if (form.offersWithDriver && (!form.withDriverPricePerDay || form.withDriverPricePerDay <= 0)) {
        toast.error("With driver daily rate must be greater than ₹0");
        return;
      }
    } else {
      if (!form.pricePerDay || Number(form.pricePerDay) <= 0) {
        toast.error("Daily rate must be greater than ₹0");
        return;
      }
    }

    setLoading(true);
    try {
      let imageUrls = await uploadImages();
      
      // FALLBACK MECHANISM: If upload failed and we have no successful URLs but the user uploaded files
      if (imageUrls.length === 0 && images.length > 0) {
        toast("Using premium high-res category preview image due to storage offline.", { icon: "⚠️", duration: 5000 });
        const lowerCat = (form.category || "").toLowerCase();
        const basePlaceholder = CATEGORY_PLACEHOLDERS[lowerCat] || 
          CATEGORY_PLACEHOLDERS.cameras; // Ultimate default
        imageUrls = images.map((_, idx) => `${basePlaceholder}&sig=${idx}`);
      }

      const publishedStatus = isDraft ? false : isKycApproved;

      const res = await createListing({
        title: form.title,
        description: form.description,
        category: form.category,
        subcategory: form.type || form.category,
        price_per_day: Number(form.pricePerDay) || (isCar ? (form.selfDrivePricePerDay || form.withDriverPricePerDay || 0) : 0),
        security_deposit: form.securityDeposit ? Number(form.securityDeposit) : 0,
        offers_self_drive: isCar ? form.offersSelfDrive : undefined,
        offers_with_driver: isCar ? form.offersWithDriver : undefined,
        self_drive_price_per_day: isCar ? form.selfDrivePricePerDay : undefined,
        with_driver_price_per_day: isCar ? form.withDriverPricePerDay : undefined,
        driver_notes: isCar ? form.driverNotes : undefined,
        location: form.location,
        city: form.city,
        state: form.state,
        map_url: form.map_url || null,
        latitude: form.latitude ?? null,
        longitude: form.longitude ?? null,
        formatted_address: form.formatted_address || null,
        place_id: form.place_id || null,
        locality: form.locality || null,
        postal_code: form.pincode || form.postal_code || null,
        landmark: form.landmark || null,
        address_source: form.address_source || 'manual',
        is_address_verified: form.is_address_verified,
        images: imageUrls,
        listing_images: imageUrls.map((url, idx) => ({ id: `temp-${idx}`, image_url: url })),
        is_available: true,
        is_published: publishedStatus,
      });

      trackEvent('listing_creation', {
        category: form.category,
        price: Number(form.pricePerDay),
        city: form.city,
        is_published: publishedStatus
      });

      if (isDraft) {
        toast.success("Listing saved as draft.");
        if (res?.id) {
          router.push(`/listings/${res.id}`);
        }
      } else if (!isKycApproved) {
        toast.success("Listing saved as draft. Complete KYC to publish.");
        if (res?.id) {
          router.push(`/listings/${res.id}`);
        }
      } else {
        if (res?.id) {
          router.push(`/listings/published-success?id=${res.id}`);
        } else {
          toast.success("Listing published successfully!");
        }
      }
    } catch (err: any) {
      console.error('[create-listing] Insert failed:', {
        code: err?.code,
        message: err?.message,
        details: err?.details,
        hint: err?.hint,
      });
      toast.error(
        err?.code === 'PGRST204'
          ? 'Listing service is updating. Please refresh the page or contact support.'
          : (err?.message || 'Failed to create listing. Please try again.')
      );
    } finally {
      setLoading(false);
    }
  };

  const canPublish =
    !!form.title.trim() && !!form.description.trim() &&
    !!form.pricePerDay && Number(form.pricePerDay) > 0 &&
    !!form.category && !!form.location.trim() &&
    !!form.city.trim() && !!form.state.trim() && images.length > 0;

  return (
    <PageContainer className="py-6 md:py-8 max-w-2xl pb-36 md:pb-12">
      <div>
        {/* KYC Warning Banner */}
        {!isKycApproved && (
          <div className="flex flex-col sm:flex-row items-start gap-3 p-4 rounded-[var(--r-md)] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 mb-6">
            <AlertCircle className="w-5 h-5 text-amber-500 mt-0.5 shrink-0" />
            <div className="flex-1">
              <p className="text-sm text-amber-800 dark:text-amber-300">
                KYC pending — listing will be saved as a draft until your verification is approved.
              </p>
            </div>
            <a href="/dashboard/profile#kyc" className="text-sm text-amber-700 dark:text-amber-400 underline font-bold whitespace-nowrap mt-2 sm:mt-0">
              Complete KYC →
            </a>
          </div>
        )}

        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <button onClick={() => router.back()} className="text-sm font-medium text-[var(--text-muted)] hover:text-[var(--text)] transition-colors">
              ← Exit
            </button>
            <span className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-wider">
              Step {step} of {TOTAL}
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-[var(--text)]">
            List Your Rental Item
          </h1>
        </div>

        {/* Step Progress */}
        <div className="flex items-center gap-2 mb-8">
          {STEPS.map(({ id, label }) => {
            const done = step > id;
            const cur = step === id;
            return (
              <div key={id} className="flex items-center gap-2 flex-1">
                <div className={`flex items-center gap-2 ${cur ? "opacity-100" : done ? "opacity-80" : "opacity-40"}`}>
                  <StepIcon stepId={id} current={step} />
                  <span className={`text-xs font-bold hidden sm:block ${cur ? "text-[var(--text)]" : "text-[var(--text-muted)]"}`}>{label}</span>
                </div>
                {id < TOTAL && <div className={`flex-1 h-px ${done ? "bg-[var(--primary)]" : "bg-[var(--border)]"}`} />}
              </div>
            );
          })}
        </div>

        {/* Step Content Card */}
        <div className="bg-[var(--bg-card)] rounded-[var(--r-xl)] shadow-card border border-[var(--border)] p-6 sm:p-8">

          {/* STEP 1 — Details */}
          {step === 1 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Item Details</h2>
              <p className="text-[var(--text-muted)] text-sm mb-8">Provide clear, accurate details to attract the right renters.</p>
              <div className="space-y-6">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Item Name *</label>
                  <input type="text" required value={form.title}
                    onChange={(e) => updateForm({ title: e.target.value })}
                    className="w-full px-4 py-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] text-sm shadow-sm"
                    placeholder="e.g. Sony A7IV Mirrorless Camera Body" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-2">Category *</label>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                    {CATEGORIES.map((cat) => {
                      const selected = form.category === cat.value;
                      return (
                        <button key={cat.value as string} type="button"
                          onClick={() => updateForm({ category: cat.value as string })}
                          className={`p-3 rounded-[var(--r-md)] border text-left transition-all ${selected
                            ? "border-[var(--primary)] bg-[var(--primary-light)] ring-1 ring-[var(--primary)]"
                            : "border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--bg)]"}`}>
                          <div className="text-xl mb-1">{getCatIcon(cat.value as string)}</div>
                          <div className="text-xs font-semibold text-[var(--text)] truncate">{cat.label}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Specifications & Condition *</label>
                  <textarea required rows={4} value={form.description}
                    onChange={(e) => updateForm({ description: e.target.value })}
                    className="w-full px-4 py-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] resize-none text-sm shadow-sm"
                    placeholder="Describe condition, accessories included, and usage rules." />
                </div>
              </div>
            </div>
          )}

          {/* STEP 2 — Location */}
          {step === 2 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Pickup Location</h2>
              <p className="text-[var(--text-muted)] text-sm mb-6">Define where renters will collect this asset. A verified Google Maps location is required.</p>

              {/* Inline Address Error Banner */}
              {addressError && (
                <div className="mb-5 flex items-start gap-3 p-4 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-300 dark:border-red-800/40 text-red-700 dark:text-red-400 animate-in fade-in duration-200">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-bold">Verified Location Required</p>
                    <p className="text-xs mt-0.5 leading-relaxed">{addressError}</p>
                  </div>
                </div>
              )}

              <VerifiedAddressField
                value={{
                  addressLine: form.location,
                  city: form.city,
                  state: form.state,
                  postalCode: form.pincode,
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
                onChange={updateAddress}
                showDetectLocation={true}
                alwaysShowDetect={true}
                addressLabel="Pickup Locality / Neighbourhood *"
                addressPlaceholder="e.g. Hitec City, Madhapur, Indiranagar"
              />
            </div>
          )}

          {/* STEP 3 — Photos (memory-safe ImagePreview component) */}
          {step === 3 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Photos</h2>
              <p className="text-[var(--text-muted)] text-sm mb-8">Upload clear images to boost booking confidence.</p>
              <div className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg)] hover:bg-[var(--primary-light)] hover:border-[var(--primary)]/50 transition-colors rounded-[var(--r-lg)] p-10 text-center">
                <input type="file" multiple accept="image/*" className="hidden" id="listing-images" onChange={handleImageChange} />
                <label htmlFor="listing-images" className="cursor-pointer flex flex-col items-center">
                  <div className="w-14 h-14 bg-[var(--bg-card)] rounded-full flex items-center justify-center shadow-sm mb-4 border border-[var(--border)]">
                    <ImagePlus className="w-6 h-6 text-[var(--primary)]" />
                  </div>
                  <span className="text-sm font-bold text-[var(--text)] mb-1">Select images</span>
                  <span className="text-xs font-semibold text-[var(--text-faint)]">Max 5 · PNG, JPG · 5MB each</span>
                </label>
              </div>
              {images.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-8">
                  {/* ✅ FIX P0: ImagePreview handles blob lifecycle — no more leak */}
                  {images.map((img, i) => (
                    <ImagePreview key={`${img.name}-${img.lastModified}`} file={img} index={i} onRemove={removeImage} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 4 — Pricing */}
          {step === 4 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Pricing</h2>
              <p className="text-[var(--text-muted)] text-sm mb-8">Set competitive rates to maximize bookings.</p>
              <div className="space-y-6 max-w-lg">
                {form.category?.toLowerCase() === 'cars' || form.category?.toLowerCase() === 'car' ? (
                  <DrivingOptionsSection
                    initialData={{
                      offersSelfDrive: form.offersSelfDrive,
                      offersWithDriver: form.offersWithDriver,
                      selfDrivePricePerDay: form.selfDrivePricePerDay,
                      withDriverPricePerDay: form.withDriverPricePerDay,
                      driverNotes: form.driverNotes,
                      pricePerDay: Number(form.pricePerDay) || null,
                    }}
                    onChange={(data) => {
                      updateForm({
                        offersSelfDrive: data.offersSelfDrive,
                        offersWithDriver: data.offersWithDriver,
                        selfDrivePricePerDay: data.selfDrivePricePerDay,
                        withDriverPricePerDay: data.withDriverPricePerDay,
                        driverNotes: data.driverNotes,
                        pricePerDay: String(data.computedPricePerDay),
                      });
                    }}
                  />
                ) : (
                  <div>
                    <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Daily Rate (₹) *</label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-faint)] font-bold">₹</span>
                      <input type="number" required min="1" value={form.pricePerDay}
                        onChange={(e) => updateForm({ pricePerDay: e.target.value })}
                        className="w-full pl-8 pr-4 py-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] text-lg font-bold shadow-sm"
                        placeholder="500" />
                    </div>
                  </div>
                )}
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Security Deposit (₹)</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-faint)] font-bold">₹</span>
                    <input type="number" min="0" value={form.securityDeposit}
                      onChange={(e) => updateForm({ securityDeposit: e.target.value })}
                      className="w-full pl-8 pr-4 py-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] text-lg font-bold shadow-sm"
                      placeholder="0" />
                  </div>
                  {form.category?.toLowerCase() === 'cameras' && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 mt-2 font-medium">
                      ⚠️ Camera listings require a security deposit greater than ₹0 when damage protection is active.
                    </p>
                  )}
                </div>
              </div>

              {/* Polished ListingPublishGuard Component integration */}
              <div className="mt-8 pt-6 border-t border-[var(--border)]">
                <ListingPublishGuard
                  isVerified={isKycApproved}
                  isSubmitting={loading}
                  onSaveDraftAction={() => handleSubmit(true)}
                  onPublishLiveAction={() => handleSubmit(false)}
                />
              </div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <div className="mt-8 flex items-center justify-between">
          <button onClick={() => setStep((s) => Math.max(s - 1, 1))}
            className={`flex items-center gap-2 px-5 py-3.5 rounded-xl font-bold text-sm transition-all border border-border-subtle bg-surface-lowest text-text-secondary hover:text-text-primary hover:bg-surface-subtle active:scale-[0.98] ${
              step === 1 ? "opacity-0 pointer-events-none" : ""
            }`}>
            <ArrowLeft className="w-4 h-4" /> Back
          </button>

          {step < TOTAL && (
            <button onClick={handleNextStep}
              className="flex items-center gap-2 bg-brand-primary hover:bg-brand-hover text-white px-8 py-3.5 rounded-xl font-bold text-sm transition-all shadow-md active:scale-[0.98]">
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
