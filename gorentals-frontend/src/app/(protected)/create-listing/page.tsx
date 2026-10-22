"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { CATEGORIES } from "@/constants";
import { compressImage } from "@/lib/image-compressor";
import {
  Camera, ImagePlus, MapPin, CheckCircle2,
  Package, Tag, ArrowRight, ArrowLeft, AlertCircle,
  ShieldCheck, AlertTriangle, FileText, Lock, Sparkles, Sliders, Clock
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { VerifiedAddressField } from "@/components/maps/VerifiedAddressField";
import { validateVerifiedAddress } from "@/lib/addressValidation";
import type { VerifiedAddress } from "@/types";
import { uploadFile } from "@/services/storage";
import { PageContainer } from "@/components/layout/PageContainer";
import Link from "next/link";
import { trackEvent } from "@/lib/analytics";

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
function ImagePreview({ file, index, onRemove }: { file: File; index: number; onRemove: (i: number) => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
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

// ─── TYPES ─────────────────────────────────────────────────────
type EquipmentSpecs = {
  brand?: string;
  model?: string;
  batteryCount?: number;
  lensIncluded?: boolean;
  lensModel?: string;
  memoryCardIncluded?: boolean;
  eventSubcategory?: string;
  wattage?: string;
  technicianRequired?: boolean;
};

type FormData = {
  title: string;
  description: string;
  category: 'cameras' | 'events';
  type: string;
  pricePerDay: string;
  securityDeposit: string;
  location: string;
  city: string;
  state: string;
  pincode: string;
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
  specs: EquipmentSpecs;
};

const CAMERA_BRANDS = [
  'Sony', 'Canon', 'Nikon', 'Fujifilm', 'Blackmagic Design', 'Panasonic', 'RED', 'DJI', 'GoPro', 'Other'
];

const EVENT_SUBCATEGORIES = [
  'Audio & Sound Systems', 'Lighting & Visual Effects', 'Stage & Trussing', 'Video & Projection', 'Special FX & Fog'
];

const INITIAL_FORM: FormData = {
  title: "",
  description: "",
  category: "cameras",
  type: "Cameras",
  pricePerDay: "",
  securityDeposit: "",
  location: "",
  city: "",
  state: "",
  pincode: "",
  map_url: "",
  latitude: null,
  longitude: null,
  formatted_address: "",
  place_id: "",
  locality: "",
  postal_code: "",
  landmark: "",
  address_source: "manual",
  is_address_verified: false,
  specs: {
    brand: "Sony",
    model: "",
    batteryCount: 1,
    lensIncluded: false,
    lensModel: "",
    memoryCardIncluded: false,
    eventSubcategory: "Audio & Sound Systems",
    wattage: "",
    technicianRequired: false,
  },
};

const STEPS = [
  { id: 1, label: "Equipment Specs", Icon: Package },
  { id: 2, label: "Pickup Location", Icon: MapPin },
  { id: 3, label: "Gear Photos", Icon: Camera },
  { id: 4, label: "Pricing & Publish", Icon: Tag },
] as const;

const TOTAL = STEPS.length;

interface ListingPublishGuardProps {
  isVerified: boolean;
  isSubmitting: boolean;
  kycStatus?: string;
  onSaveDraftAction: () => Promise<void>;
  onPublishLiveAction: () => Promise<void>;
}

function ListingPublishGuard({ isVerified, isSubmitting, kycStatus, onSaveDraftAction, onPublishLiveAction }: ListingPublishGuardProps) {
  const isKycInReview = !isVerified && (kycStatus === 'SUBMITTED' || kycStatus === 'PENDING');

  return (
    <div className="bg-surface-lowest border border-border-subtle/50 rounded-[2rem] p-6 md:p-8 shadow-sm space-y-6 max-w-3xl mx-auto">
      <div className="flex flex-col sm:flex-row items-start gap-4 pb-4 border-b border-border-subtle/40">
        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border shadow-sm ${
          isVerified 
            ? 'bg-status-success-bg border-status-success-border/30 text-status-success-text' 
            : isKycInReview
            ? 'bg-indigo-50 dark:bg-indigo-950/30 border-indigo-500/30 text-indigo-700 dark:text-indigo-300'
            : 'bg-status-warn-bg border-status-warning-border/30 text-status-warn-text'
        }`}>
          {isVerified ? (
            <ShieldCheck className="w-6 h-6" />
          ) : isKycInReview ? (
            <Clock className="w-6 h-6 animate-pulse" />
          ) : (
            <AlertTriangle className="w-6 h-6" />
          )}
        </div>
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-black text-text-primary tracking-tight">Marketplace Publication Gate</h3>
            {isKycInReview && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-300/40">
                Goes live after verification
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-text-secondary leading-relaxed">
            {isVerified 
              ? 'Your owner compliance profile is approved. Publishing will make this gear live on GoRentls immediately.' 
              : isKycInReview
              ? 'Your store KYC is currently under review. You can create gear listings now — they will be saved securely as drafts and go live automatically once verification is approved.'
              : 'Your owner compliance review is pending. You can save your gear configuration as a draft, which can be published once your documents are approved.'}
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
          disabled={isSubmitting}
          className="h-12 rounded-full font-black text-xs uppercase tracking-widest transition-all flex items-center justify-center gap-2 active:scale-[0.98] bg-brand-primary text-white hover:bg-brand-hover shadow-lg shadow-brand-500/10 disabled:opacity-50"
        >
          <span>{isKycInReview ? 'Submit (Goes Live After Verification)' : 'Publish Gear Live'}</span>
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
  const [uploadError, setUploadError] = useState<string | null>(null);

  const isOwner = user?.userType === "OWNER" || user?.userType === "ADMIN" || user?.role === "OWNER" || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isKycApproved = user?.kycStatus === "APPROVED" || user?.role === "ADMIN" || user?.userType === "ADMIN";

  useEffect(() => {
    if (user && !isOwner) {
      router.replace("/dashboard");
    }
  }, [user, isOwner, router]);

  if (!isOwner) return null;

  const updateForm = (updates: Partial<FormData>) => setForm((prev) => ({ ...prev, ...updates }));
  const updateSpecs = (specsUpdate: Partial<EquipmentSpecs>) => setForm((prev) => ({
    ...prev,
    specs: { ...prev.specs, ...specsUpdate },
  }));

  const updateAddress = (addr: VerifiedAddress) => {
    setAddressError(null);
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
    const selectedFiles = Array.from(e.target.files);

    // Hard 5MB limit check BEFORE compression
    const oversized = selectedFiles.filter(f => f.size > 5 * 1024 * 1024);
    if (oversized.length > 0) {
      toast.error(`Image exceeds 5MB limit (${oversized[0].name}). Please upload photos under 5MB.`);
    }

    const validFiles = selectedFiles.filter(f => f.size <= 5 * 1024 * 1024);
    const picked = validFiles.slice(0, 5 - images.length);
    setImages((prev) => [...prev, ...picked]);
    setUploadError(null);
  };

  const removeImage = (i: number) => {
    setImages((prev) => prev.filter((_, idx) => idx !== i));
    setUploadError(null);
  };

  const uploadImages = async (): Promise<string[]> => {
    const urls: string[] = [];
    setUploadError(null);

    for (const file of images) {
      try {
        const compressedFile = await compressImage(file);
        const uuid = Math.random().toString(36).substring(2, 10);
        const fileName = `listings/${user?.id || 'owner'}/${Date.now()}-${uuid}.webp`;
        const url = await uploadFile(compressedFile, "listing-images", fileName);
        urls.push(url);
      } catch (err: any) {
        console.error("Failed to upload image:", file.name, err);
        const errMsg = `Failed to upload image ${file.name}. Please re-select or try again.`;
        setUploadError(errMsg);
        toast.error(errMsg);
        throw new Error(errMsg);
      }
    }
    return urls;
  };

  const handleNextStep = () => {
    if (step === 1) {
      const trimmedTitle = form.title.trim();
      if (trimmedTitle.length < 3 || trimmedTitle.length > 120) {
        toast.error("Item name must be between 3 and 120 characters.");
        return;
      }
      const trimmedDesc = form.description.trim();
      if (trimmedDesc.length < 20) {
        toast.error("Description must be at least 20 characters to describe gear condition and inclusions.");
        return;
      }
      if (form.category === 'cameras') {
        if (!form.specs.model?.trim()) {
          toast.error("Camera model name is required (e.g. A7 IV, EOS R5).");
          return;
        }
      }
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
        const errMsg = validation.error || "Please select a verified pickup location using the map or autocomplete.";
        setAddressError(errMsg);
        toast.error(errMsg);
        return;
      }
      setAddressError(null);
    } else if (step === 3) {
      if (images.length === 0) {
        toast.error("Please upload at least one gear photo.");
        return;
      }
    }
    setStep((s) => Math.min(s + 1, TOTAL));
  };

  const handleSubmit = async (isDraft: boolean = false) => {
    if (images.length === 0) {
      toast.error("At least one gear photo is required.");
      return;
    }
    if (images.length > 5) {
      toast.error("Maximum 5 photos allowed.");
      return;
    }

    const price = Number(form.pricePerDay);
    if (!price || price <= 0 || price > 10_000_000) {
      toast.error("Daily rental rate must be greater than ₹0 and under ₹1,00,00,000.");
      return;
    }

    const deposit = form.securityDeposit ? Number(form.securityDeposit) : 0;
    if (deposit < 0 || deposit > 10_000_000) {
      toast.error("Security deposit cannot be negative.");
      return;
    }

    if (form.category === 'cameras' && deposit <= 0) {
      toast.error("Camera listings require a refundable security deposit greater than ₹0.");
      return;
    }

    setLoading(true);
    setUploadError(null);

    try {
      // 1. Upload images (strictly scoped to listings/owner_id/*, zero fallback placeholders)
      const imageUrls = await uploadImages();
      if (imageUrls.length === 0) {
        throw new Error("No images were successfully uploaded.");
      }

      // 2. Assemble authoritative payload
      const subcategory = form.category === 'cameras' 
        ? (form.specs.brand || 'Camera') 
        : (form.specs.eventSubcategory || 'Events');

      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        subcategory,
        price_per_day: price,
        security_deposit: deposit,
        location: form.location,
        city: form.city,
        state: form.state,
        pincode: form.pincode,
        map_url: form.map_url || null,
        latitude: form.latitude,
        longitude: form.longitude,
        formatted_address: form.formatted_address,
        place_id: form.place_id,
        locality: form.locality,
        postal_code: form.postal_code || form.pincode,
        landmark: form.landmark,
        address_source: form.address_source,
        is_address_verified: form.is_address_verified,
        images: imageUrls,
        specifications: {
          category: form.category,
          ...form.specs,
        },
        publish: !isDraft,
      };

      // 3. Post to Server Endpoint (enforces server-side activation gate)
      const res = await fetch('/api/owner/listings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || 'Failed to save listing');
      }

      trackEvent('listing_creation', {
        category: form.category,
        price,
        city: form.city,
        published: data.published,
      });

      if (isDraft) {
        toast.success("Listing saved as draft.");
        router.push("/owner/listings");
      } else if (data.published) {
        toast.success("Listing published successfully!");
        if (data.listing?.id) {
          router.push(`/listings/${data.listing.id}`);
        } else {
          router.push("/owner/listings");
        }
      } else {
        // Gate check held the item as draft
        toast(data.gateReason ? `Saved as draft: ${data.gateReason}` : 'Saved as draft. Identity verification required before live publishing.', {
          icon: '⚠️',
          duration: 6000,
        });
        router.push("/owner/listings");
      }
    } catch (err: any) {
      console.error('[create-listing] Submission failed:', err);
      toast.error(err?.message || 'Failed to save listing. Please check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  const dailyPrice = Number(form.pricePerDay) || 0;
  const depositAmount = Number(form.securityDeposit) || 0;

  return (
    <PageContainer className="py-6 md:py-8 max-w-2xl pb-36 md:pb-12">
      <div>
        {/* Compliance Warning Banner */}
        {!isKycApproved && (
          <div className="flex flex-col sm:flex-row items-start gap-3 p-4 rounded-[var(--r-md)] bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 mb-6">
            <AlertCircle className="w-5 h-5 text-amber-500 mt-0.5 shrink-0" />
            <div className="flex-1">
              <p className="text-sm text-amber-800 dark:text-amber-300 font-medium">
                Owner compliance review pending. You can create and save full gear listings as drafts; they can be activated once compliance verification completes.
              </p>
            </div>
            <Link href="/dashboard/kyc" className="text-sm text-amber-700 dark:text-amber-400 underline font-bold whitespace-nowrap mt-2 sm:mt-0">
              Verify Account →
            </Link>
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
            List Equipment for Rent
          </h1>
          <p className="text-xs text-text-secondary mt-1 font-medium">
            GoRentls Equipment Marketplace · 0% Commission Beta Launch
          </p>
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

          {/* STEP 1 — Equipment Specs */}
          {step === 1 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Equipment Category & Specs</h2>
              <p className="text-[var(--text-muted)] text-sm mb-6">Select your equipment category and specify gear configuration.</p>
              
              <div className="space-y-6">
                {/* Category Selection with Legal Vehicle Block */}
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-2">Category *</label>
                  <div className="grid grid-cols-2 gap-3">
                    {/* Cameras (Active) */}
                    <button
                      type="button"
                      onClick={() => updateForm({ category: 'cameras', type: 'Cameras' })}
                      className={`p-4 rounded-[var(--r-md)] border text-left transition-all ${
                        form.category === 'cameras'
                          ? "border-[var(--primary)] bg-[var(--primary-light)] ring-2 ring-[var(--primary)]"
                          : "border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--bg)]"
                      }`}
                    >
                      <div className="text-2xl mb-1.5">📷</div>
                      <div className="text-sm font-bold text-[var(--text)]">Cameras & Lenses</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Bodies, glass, cine gear, lighting</div>
                    </button>

                    {/* Events (Active) */}
                    <button
                      type="button"
                      onClick={() => updateForm({ category: 'events', type: 'Events' })}
                      className={`p-4 rounded-[var(--r-md)] border text-left transition-all ${
                        form.category === 'events'
                          ? "border-[var(--primary)] bg-[var(--primary-light)] ring-2 ring-[var(--primary)]"
                          : "border-[var(--border)] hover:border-[var(--border-strong)] bg-[var(--bg)]"
                      }`}
                    >
                      <div className="text-2xl mb-1.5">🎉</div>
                      <div className="text-sm font-bold text-[var(--text)]">Event Equipment</div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Sound, stages, party lights, visual gear</div>
                    </button>

                    {/* Cars (Locked) */}
                    <div className="p-4 rounded-[var(--r-md)] border border-border-subtle bg-surface-subtle/60 opacity-60 relative cursor-not-allowed">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-2xl">🚗</span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded-full">
                          <Lock className="w-2.5 h-2.5" /> Paused
                        </span>
                      </div>
                      <div className="text-sm font-bold text-text-muted">Cars</div>
                      <div className="text-[10px] text-text-faint mt-1 leading-snug">
                        Opening soon pending Telangana transport licensing
                      </div>
                    </div>

                    {/* Bikes (Locked) */}
                    <div className="p-4 rounded-[var(--r-md)] border border-border-subtle bg-surface-subtle/60 opacity-60 relative cursor-not-allowed">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-2xl">🏍️</span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 rounded-full">
                          <Lock className="w-2.5 h-2.5" /> Paused
                        </span>
                      </div>
                      <div className="text-sm font-bold text-text-muted">Motorcycles & Scooters</div>
                      <div className="text-[10px] text-text-faint mt-1 leading-snug">
                        Opening soon pending commercial permit clearance
                      </div>
                    </div>
                  </div>
                </div>

                {/* Title */}
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Item Name / Title *</label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => updateForm({ title: e.target.value })}
                    className="w-full px-4 py-3 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] text-sm shadow-sm"
                    placeholder={form.category === 'cameras' ? "e.g. Sony A7 IV Mirrorless Camera Kit" : "e.g. JBL PartyBox 1000W High Power Audio System"}
                  />
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">3 to 120 characters.</p>
                </div>

                {/* Dynamic Camera Specs */}
                {form.category === 'cameras' && (
                  <div className="p-4 rounded-2xl bg-surface-subtle/70 border border-border-subtle space-y-4">
                    <div className="flex items-center gap-2 pb-2 border-b border-border-subtle/60 text-xs font-bold text-text-primary uppercase tracking-wider">
                      <Sliders className="w-3.5 h-3.5 text-brand-primary" /> Camera Hardware Specifications
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[var(--text)] mb-1">Brand *</label>
                        <select
                          value={form.specs.brand || 'Sony'}
                          onChange={(e) => updateSpecs({ brand: e.target.value })}
                          className="w-full px-3 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-xs font-medium text-[var(--text)] focus:ring-2 focus:ring-[var(--primary)]"
                        >
                          {CAMERA_BRANDS.map((b) => (
                            <option key={b} value={b}>{b}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[var(--text)] mb-1">Model Name / Number *</label>
                        <input
                          type="text"
                          required
                          value={form.specs.model || ''}
                          onChange={(e) => updateSpecs({ model: e.target.value })}
                          placeholder="e.g. A7 IV, EOS R6, FX3"
                          className="w-full px-3 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-xs text-[var(--text)]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[var(--text)] mb-1">Batteries Included</label>
                        <input
                          type="number"
                          min="1"
                          max="10"
                          value={form.specs.batteryCount || 1}
                          onChange={(e) => updateSpecs({ batteryCount: Math.max(1, parseInt(e.target.value) || 1) })}
                          className="w-full px-3 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-xs text-[var(--text)]"
                        />
                      </div>

                      <div className="flex items-center justify-between pt-5">
                        <label className="text-xs font-bold text-[var(--text)] cursor-pointer">
                          SD / CFexpress Card Included
                        </label>
                        <input
                          type="checkbox"
                          checked={form.specs.memoryCardIncluded || false}
                          onChange={(e) => updateSpecs({ memoryCardIncluded: e.target.checked })}
                          className="w-4 h-4 rounded text-brand-primary"
                        />
                      </div>
                    </div>

                    <div className="pt-2">
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-bold text-[var(--text)] cursor-pointer">
                          Lens Included with Body
                        </label>
                        <input
                          type="checkbox"
                          checked={form.specs.lensIncluded || false}
                          onChange={(e) => updateSpecs({ lensIncluded: e.target.checked })}
                          className="w-4 h-4 rounded text-brand-primary"
                        />
                      </div>
                      {form.specs.lensIncluded && (
                        <input
                          type="text"
                          value={form.specs.lensModel || ''}
                          onChange={(e) => updateSpecs({ lensModel: e.target.value })}
                          placeholder="e.g. Sony FE 24-70mm f/2.8 GM II"
                          className="w-full px-3 py-2 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-xs text-[var(--text)] mt-1"
                        />
                      )}
                    </div>
                  </div>
                )}

                {/* Dynamic Event Specs */}
                {form.category === 'events' && (
                  <div className="p-4 rounded-2xl bg-surface-subtle/70 border border-border-subtle space-y-4">
                    <div className="flex items-center gap-2 pb-2 border-b border-border-subtle/60 text-xs font-bold text-text-primary uppercase tracking-wider">
                      <Sliders className="w-3.5 h-3.5 text-brand-primary" /> Event Equipment Specifications
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-[var(--text)] mb-1">Equipment Type *</label>
                        <select
                          value={form.specs.eventSubcategory || EVENT_SUBCATEGORIES[0]}
                          onChange={(e) => updateSpecs({ eventSubcategory: e.target.value })}
                          className="w-full px-3 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-xs font-medium text-[var(--text)] focus:ring-2 focus:ring-[var(--primary)]"
                        >
                          {EVENT_SUBCATEGORIES.map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[var(--text)] mb-1">Wattage / Power Specs</label>
                        <input
                          type="text"
                          value={form.specs.wattage || ''}
                          onChange={(e) => updateSpecs({ wattage: e.target.value })}
                          placeholder="e.g. 1500W RMS, 16A Power"
                          className="w-full px-3 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] text-xs text-[var(--text)]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2">
                      <label className="text-xs font-bold text-[var(--text)] cursor-pointer">
                        Setup Technician Required / Included
                      </label>
                      <input
                        type="checkbox"
                        checked={form.specs.technicianRequired || false}
                        onChange={(e) => updateSpecs({ technicianRequired: e.target.checked })}
                        className="w-4 h-4 rounded text-brand-primary"
                      />
                    </div>
                  </div>
                )}

                {/* Description */}
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Description & Accessories Included *</label>
                  <textarea
                    required
                    rows={4}
                    value={form.description}
                    onChange={(e) => updateForm({ description: e.target.value })}
                    className="w-full px-4 py-3 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] resize-none text-sm shadow-sm"
                    placeholder="Describe equipment condition, included cables/cases, pickup requirements, and care instructions."
                  />
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">Minimum 20 characters.</p>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2 — Location */}
          {step === 2 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Pickup Location</h2>
              <p className="text-[var(--text-muted)] text-sm mb-6">Specify where the renter will inspect and collect the equipment.</p>

              {addressError && (
                <div className="mb-4 p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 rounded-xl text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{addressError}</span>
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
                addressLabel="Pickup Locality / Studio Address *"
                addressPlaceholder="e.g. Hitec City, Madhapur, Jubilee Hills"
              />
            </div>
          )}

          {/* STEP 3 — Photos */}
          {step === 3 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Equipment Photos</h2>
              <p className="text-[var(--text-muted)] text-sm mb-6">Upload clear photos showing the current condition and accessories.</p>

              {uploadError && (
                <div className="mb-4 p-4 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 rounded-2xl text-red-700 dark:text-red-300 text-xs flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 text-red-500" />
                  <span className="font-semibold">{uploadError}</span>
                </div>
              )}

              <div className="border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg)] hover:bg-[var(--primary-light)] hover:border-[var(--primary)]/50 transition-colors rounded-[var(--r-lg)] p-10 text-center">
                <input
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  id="listing-images"
                  onChange={handleImageChange}
                />
                <label htmlFor="listing-images" className="cursor-pointer flex flex-col items-center">
                  <div className="w-14 h-14 bg-[var(--bg-card)] rounded-full flex items-center justify-center shadow-sm mb-4 border border-[var(--border)]">
                    <ImagePlus className="w-6 h-6 text-[var(--primary)]" />
                  </div>
                  <span className="text-sm font-bold text-[var(--text)] mb-1">Select equipment photos</span>
                  <span className="text-xs font-semibold text-[var(--text-faint)]">1 to 5 images · JPG, PNG, WebP · Max 5MB each</span>
                </label>
              </div>

              {images.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-8">
                  {images.map((img, i) => (
                    <ImagePreview key={`${img.name}-${img.lastModified}`} file={img} index={i} onRemove={removeImage} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 4 — Pricing & Publish */}
          {step === 4 && (
            <div>
              <h2 className="text-2xl font-display font-bold text-[var(--text)] mb-2">Pricing & Earnings</h2>
              <p className="text-[var(--text-muted)] text-sm mb-6">Set your daily rental rate and security deposit.</p>

              <div className="space-y-6 max-w-lg">
                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">Daily Rental Rate (₹) *</label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-faint)] font-bold">₹</span>
                    <input
                      type="number"
                      required
                      min="1"
                      max="10000000"
                      value={form.pricePerDay}
                      onChange={(e) => updateForm({ pricePerDay: e.target.value })}
                      className="w-full pl-8 pr-4 py-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] text-lg font-bold shadow-sm"
                      placeholder="1500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-semibold text-[var(--text)] mb-1.5">
                    Refundable Security Deposit (₹) {form.category === 'cameras' ? '*' : ''}
                  </label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--text-faint)] font-bold">₹</span>
                    <input
                      type="number"
                      min="0"
                      max="10000000"
                      value={form.securityDeposit}
                      onChange={(e) => updateForm({ securityDeposit: e.target.value })}
                      className="w-full pl-8 pr-4 py-3.5 bg-[var(--bg)] border border-[var(--border)] rounded-[var(--r-md)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] transition-all text-[var(--text)] text-lg font-bold shadow-sm"
                      placeholder="5000"
                    />
                  </div>
                  <p className="text-xs text-text-secondary mt-1.5 font-medium">
                    Collected directly by you from the customer upon pickup. Refunded when gear is returned in good condition.
                  </p>
                </div>

                {/* 0% Commission Earnings Card */}
                <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-500/10 via-emerald-500/5 to-transparent border border-emerald-500/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                      Owner Earnings Breakdown
                    </span>
                    <span className="text-[11px] font-black bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 px-2 py-0.5 rounded-full">
                      0% Fee Beta
                    </span>
                  </div>

                  <div className="space-y-1.5 pt-1 text-xs">
                    <div className="flex justify-between text-text-secondary">
                      <span>Daily Rental Rate:</span>
                      <span className="font-bold text-text-primary">₹{dailyPrice.toLocaleString('en-IN')}/day</span>
                    </div>
                    <div className="flex justify-between text-text-secondary">
                      <span>GoRentls Commission (Beta Launch):</span>
                      <span className="font-bold text-emerald-600 dark:text-emerald-400">₹0 (0%)</span>
                    </div>
                    <div className="flex justify-between text-sm font-black pt-2 border-t border-emerald-500/20 text-text-primary">
                      <span>Net Payout to You:</span>
                      <span className="text-emerald-600 dark:text-emerald-400">₹{dailyPrice.toLocaleString('en-IN')}/day (100%)</span>
                    </div>
                  </div>

                  <p className="text-[11px] text-text-muted leading-relaxed pt-1">
                    GoRentls charges 0% commission during beta. You collect 100% of rental payments and security deposits directly from the renter offline or via UPI.
                  </p>
                </div>
              </div>

              {/* Server-Guarded Publish Section */}
              <div className="mt-8 pt-6 border-t border-[var(--border)]">
                <ListingPublishGuard
                  isVerified={isKycApproved}
                  kycStatus={user?.kycStatus}
                  isSubmitting={loading}
                  onSaveDraftAction={() => handleSubmit(true)}
                  onPublishLiveAction={() => handleSubmit(false)}
                />
              </div>
            </div>
          )}
        </div>

        {/* Wizard Navigation */}
        <div className="mt-8 flex items-center justify-between">
          <button
            onClick={() => setStep((s) => Math.max(s - 1, 1))}
            className={`flex items-center gap-2 px-5 py-3.5 rounded-xl font-bold text-sm transition-all border border-border-subtle bg-surface-lowest text-text-secondary hover:text-text-primary hover:bg-surface-subtle active:scale-[0.98] ${
              step === 1 ? "opacity-0 pointer-events-none" : ""
            }`}
          >
            <ArrowLeft className="w-4 h-4" /> Back
          </button>

          {step < TOTAL && (
            <button
              onClick={handleNextStep}
              className="flex items-center gap-2 bg-brand-primary hover:bg-brand-hover text-white px-8 py-3.5 rounded-xl font-bold text-sm transition-all shadow-md active:scale-[0.98]"
            >
              Continue <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </PageContainer>
  );
}
