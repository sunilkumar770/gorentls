"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { toast } from "react-hot-toast";
import { CATEGORIES, VEHICLE_SUBTYPES, PERMIT_TYPES } from "@/constants";
import { CATEGORY_SEATING_LIMITS } from "@/lib/validations/vehicleListing";
import { compressImage } from "@/lib/image-compressor";
import {
  Car, Bike, Truck, Bus, ImagePlus, MapPin, CheckCircle2,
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
type VehicleFormCategory = 'cars' | 'bikes' | 'vans' | 'tempo_travellers' | 'mini_buses' | 'buses';

type FormData = {
  title: string;
  description: string;
  category: VehicleFormCategory;
  vehicle_subtype: string;
  seating_capacity: number;
  has_ac: boolean;
  driver_option: 'self_drive' | 'with_driver' | 'both';
  daily_km_limit: string;
  extra_km_rate: string;
  fuel_type: string;
  transmission: string;
  registration_number: string;
  permit_type: string;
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
};

const INITIAL_FORM: FormData = {
  title: "",
  description: "",
  category: "cars",
  vehicle_subtype: "SUV",
  seating_capacity: 7,
  has_ac: true,
  driver_option: "both",
  daily_km_limit: "300",
  extra_km_rate: "15",
  fuel_type: "DIESEL",
  transmission: "MANUAL",
  registration_number: "",
  permit_type: "ALL_INDIA_TOURIST_PERMIT",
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
};

const STEPS = [
  { id: 1, label: "Vehicle & Fleet Specs", Icon: Package },
  { id: 2, label: "Garage / Depot Location", Icon: MapPin },
  { id: 3, label: "Vehicle Photos", Icon: ImagePlus },
  { id: 4, label: "Charter Rates & Submit", Icon: Tag },
] as const;

const TOTAL = STEPS.length;

export default function CreateListingPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [images, setImages] = useState<File[]>([]);
  const [form, setForm] = useState<FormData>(INITIAL_FORM);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const isOwner = user?.userType === "OWNER" || user?.userType === "ADMIN" || user?.role === "OWNER" || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  useEffect(() => {
    if (user && !isOwner) {
      router.replace("/dashboard");
    }
  }, [user, isOwner, router]);

  if (!isOwner) return null;

  const updateForm = (updates: Partial<FormData>) => {
    setForm((prev) => {
      const next = { ...prev, ...updates };
      // Enforce category driver_option constraints
      if (updates.category) {
        const cat = updates.category;
        if (cat === 'tempo_travellers' || cat === 'mini_buses' || cat === 'buses') {
          next.driver_option = 'with_driver';
        } else if (cat === 'bikes') {
          next.driver_option = 'self_drive';
          next.has_ac = false;
        }
        // Set default seating within bracket
        const limits = CATEGORY_SEATING_LIMITS[cat];
        if (limits && (next.seating_capacity < limits.min || next.seating_capacity > limits.max)) {
          next.seating_capacity = limits.min;
        }
        // Default subtype
        const subtypes = VEHICLE_SUBTYPES[cat];
        if (subtypes && subtypes.length > 0) {
          next.vehicle_subtype = subtypes[0];
        }
      }
      return next;
    });
  };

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
        toast.error("Vehicle title must be between 3 and 120 characters.");
        return;
      }
      const trimmedDesc = form.description.trim();
      if (trimmedDesc.length < 10) {
        toast.error("Description must be at least 10 characters to describe vehicle condition.");
        return;
      }
      const limits = CATEGORY_SEATING_LIMITS[form.category];
      if (limits && (form.seating_capacity < limits.min || form.seating_capacity > limits.max)) {
        toast.error(`${form.category} seating capacity must be between ${limits.min} and ${limits.max} seats.`);
        return;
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
        toast.error("Please upload at least one vehicle photo.");
        return;
      }
    }
    setStep((s) => Math.min(s + 1, TOTAL));
  };

  const handleSubmit = async (isDraft: boolean = false) => {
    if (images.length === 0) {
      toast.error("At least one vehicle photo is required.");
      return;
    }
    if (images.length > 5) {
      toast.error("Maximum 5 photos allowed.");
      return;
    }

    const price = Number(form.pricePerDay);
    if (!price || price <= 0 || price > 10_000_000) {
      toast.error("Daily rental rate must be a valid positive amount.");
      return;
    }

    const deposit = form.securityDeposit ? Number(form.securityDeposit) : 0;
    if (deposit < 0 || deposit > 10_000_000) {
      toast.error("Security deposit cannot be negative.");
      return;
    }

    setLoading(true);
    setUploadError(null);

    try {
      const imageUrls = await uploadImages();
      if (imageUrls.length === 0) {
        throw new Error("No images were successfully uploaded.");
      }

      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category,
        vehicle_subtype: form.vehicle_subtype || null,
        seating_capacity: Number(form.seating_capacity),
        has_ac: form.has_ac,
        driver_option: form.driver_option,
        daily_km_limit: form.daily_km_limit ? Number(form.daily_km_limit) : null,
        extra_km_rate: form.extra_km_rate ? Number(form.extra_km_rate) : null,
        fuel_type: form.fuel_type || null,
        transmission: form.transmission || null,
        registration_number: form.registration_number || null,
        permit_type: form.permit_type || 'NOT_APPLICABLE',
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
        publish: !isDraft,
      };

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

      toast.success(data.message || "Vehicle listing saved successfully!");
      router.push("/owner/listings");
    } catch (err: any) {
      console.error("Listing submission failed:", err);
      toast.error(err.message || "An unexpected error occurred.");
    } finally {
      setLoading(false);
    }
  };

  const seatingLimits = CATEGORY_SEATING_LIMITS[form.category] || { min: 1, max: 60 };
  const currentSubtypes = VEHICLE_SUBTYPES[form.category] || [];

  return (
    <PageContainer>
      <div className="max-w-4xl mx-auto py-8 px-4 sm:px-6">
        {/* Header */}
        <div className="mb-8">
          <Link href="/owner/listings" className="inline-flex items-center gap-1.5 text-xs font-semibold text-text-secondary hover:text-text-primary mb-3 transition">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Fleet Inventory
          </Link>
          <h1 className="text-3xl font-extrabold text-text-primary">List a Travel Vehicle</h1>
          <p className="text-text-secondary text-sm mt-1">
            Publish tourist cars, tempo travellers, and coaches directly to tourists and group travelers.
          </p>
        </div>

        {/* Steps indicator */}
        <div className="flex items-center justify-between mb-8 pb-4 border-b border-border-subtle">
          {STEPS.map((s) => {
            const Icon = s.Icon;
            const isActive = step === s.id;
            const isCompleted = step > s.id;
            return (
              <div key={s.id} className="flex items-center gap-2">
                <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition ${
                  isActive
                    ? 'bg-brand-primary text-white shadow-sm'
                    : isCompleted
                    ? 'bg-emerald-600 text-white'
                    : 'bg-surface-raised text-text-muted'
                }`}>
                  {isCompleted ? <CheckCircle2 className="w-4 h-4" /> : s.id}
                </div>
                <span className={`text-xs font-semibold hidden sm:inline ${isActive ? 'text-text-primary' : 'text-text-muted'}`}>
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* Form Body */}
        <div className="bg-surface-base rounded-2xl border border-border-subtle p-6 sm:p-8 shadow-sm">
          {/* STEP 1: Fleet Specs */}
          {step === 1 && (
            <div className="space-y-6">
              <div>
                <label className="block text-sm font-bold text-text-primary mb-2">Select Vehicle Category *</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {CATEGORIES.map((cat) => {
                    const isSelected = form.category === cat.value;
                    return (
                      <button
                        key={cat.value}
                        type="button"
                        onClick={() => updateForm({ category: cat.value as VehicleFormCategory })}
                        className={`p-3.5 rounded-xl border text-left transition flex flex-col justify-between ${
                          isSelected
                            ? 'border-brand-primary bg-brand-primary/10 ring-2 ring-brand-primary'
                            : 'border-border-subtle hover:border-border-strong bg-surface-raised'
                        }`}
                      >
                        <span className="text-xs font-bold text-text-primary">{cat.label}</span>
                        <span className="text-[11px] text-text-muted mt-1">
                          {CATEGORY_SEATING_LIMITS[cat.value]?.min}–{CATEGORY_SEATING_LIMITS[cat.value]?.max} Seats
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Title & Subtype */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Vehicle Title / Model *</label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => updateForm({ title: e.target.value })}
                    placeholder="e.g. Force Tempo Traveller 17-Seater Maharaja"
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Fleet Subtype *</label>
                  <select
                    value={form.vehicle_subtype}
                    onChange={(e) => updateForm({ vehicle_subtype: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  >
                    {currentSubtypes.map((sub) => (
                      <option key={sub} value={sub}>{sub}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Seating Capacity & AC */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">
                    Seating Capacity ({seatingLimits.min}–{seatingLimits.max} Seats) *
                  </label>
                  <input
                    type="number"
                    min={seatingLimits.min}
                    max={seatingLimits.max}
                    value={form.seating_capacity}
                    onChange={(e) => updateForm({ seating_capacity: Number(e.target.value) })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Air Conditioning (AC) *</label>
                  <select
                    value={form.has_ac ? 'true' : 'false'}
                    onChange={(e) => updateForm({ has_ac: e.target.value === 'true' })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  >
                    <option value="true">Air Conditioned (AC)</option>
                    <option value="false">Non-AC</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Driver Option *</label>
                  <select
                    value={form.driver_option}
                    disabled={form.category === 'tempo_travellers' || form.category === 'mini_buses' || form.category === 'buses' || form.category === 'bikes'}
                    onChange={(e) => updateForm({ driver_option: e.target.value as any })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none disabled:opacity-70"
                  >
                    <option value="with_driver">With Driver (Commercial Chauffeur)</option>
                    <option value="self_drive">Self Drive Only</option>
                    <option value="both">Both Available</option>
                  </select>
                </div>
              </div>

              {/* Technical Specifications */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Fuel Type</label>
                  <select
                    value={form.fuel_type}
                    onChange={(e) => updateForm({ fuel_type: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  >
                    <option value="DIESEL">Diesel</option>
                    <option value="PETROL">Petrol</option>
                    <option value="CNG">CNG</option>
                    <option value="EV">Electric (EV)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Transmission</label>
                  <select
                    value={form.transmission}
                    onChange={(e) => updateForm({ transmission: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  >
                    <option value="MANUAL">Manual</option>
                    <option value="AUTOMATIC">Automatic</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Daily KM Limit</label>
                  <input
                    type="number"
                    value={form.daily_km_limit}
                    onChange={(e) => updateForm({ daily_km_limit: e.target.value })}
                    placeholder="e.g. 300 km"
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Extra KM Rate (₹/km)</label>
                  <input
                    type="number"
                    value={form.extra_km_rate}
                    onChange={(e) => updateForm({ extra_km_rate: e.target.value })}
                    placeholder="e.g. ₹15/km"
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  />
                </div>
              </div>

              {/* Commercial Registration & Permit */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-surface-raised border border-border-subtle">
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Commercial Registration Number *</label>
                  <input
                    type="text"
                    value={form.registration_number}
                    onChange={(e) => updateForm({ registration_number: e.target.value.toUpperCase() })}
                    placeholder="e.g. TS09UB1234 (Yellow Plate)"
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-base text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none uppercase font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-text-primary mb-1">Tourist Permit Scheme *</label>
                  <select
                    value={form.permit_type}
                    onChange={(e) => updateForm({ permit_type: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-base text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                  >
                    {PERMIT_TYPES.map((p) => (
                      <option key={p.value} value={p.value}>{p.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="block text-xs font-bold text-text-primary mb-1">Fleet Vehicle Description *</label>
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={(e) => updateForm({ description: e.target.value })}
                  placeholder="Detail vehicle condition, tour charter amenities, sound system, luggage boot space, and driver allowance terms."
                  className="w-full p-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                />
              </div>
            </div>
          )}

          {/* STEP 2: Depot Location */}
          {step === 2 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-text-primary mb-1">Fleet Depot / Garage Location</h3>
                <p className="text-xs text-text-secondary mb-4">
                  Set the verified pickup counter where tourists will inspect and collect the vehicle.
                </p>
                <VerifiedAddressField
                  value={{
                    addressLine: form.location,
                    city: form.city,
                    state: form.state,
                    postalCode: form.postal_code || form.pincode,
                    lat: form.latitude || undefined,
                    lng: form.longitude || undefined,
                    formattedAddress: form.formatted_address,
                    placeId: form.place_id,
                    locality: form.locality,
                    isVerified: form.is_address_verified,
                  }}
                  onChange={updateAddress}
                />
                {addressError && (
                  <p className="text-xs text-rose-500 font-medium mt-1">{addressError}</p>
                )}
              </div>
            </div>
          )}

          {/* STEP 3: Photos */}
          {step === 3 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-text-primary mb-1">Vehicle Photos</h3>
                <p className="text-xs text-text-secondary mb-4">
                  Upload 1 to 5 clear photos showing exterior, interior seating, and luggage space.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-4">
                  {images.map((file, idx) => (
                    <ImagePreview key={idx} file={file} index={idx} onRemove={removeImage} />
                  ))}
                  {images.length < 5 && (
                    <label className="aspect-video border-2 border-dashed border-border-subtle rounded-xl flex flex-col items-center justify-center cursor-pointer hover:border-brand-primary transition bg-surface-raised">
                      <ImagePlus className="w-6 h-6 text-text-muted mb-1" />
                      <span className="text-xs font-semibold text-text-secondary">Add Photo</span>
                      <input type="file" accept="image/*" multiple onChange={handleImageChange} className="hidden" />
                    </label>
                  )}
                </div>
                {uploadError && <p className="text-xs text-red-500">{uploadError}</p>}
              </div>
            </div>
          )}

          {/* STEP 4: Rates & Publish */}
          {step === 4 && (
            <div className="space-y-6">
              <div>
                <h3 className="text-lg font-bold text-text-primary mb-1">Commercial Charter Rates & Advance</h3>
                <p className="text-xs text-text-secondary mb-4">
                  Set the daily charter rental rate. A 15% booking token is collected online to lock reservations, and the balance is paid at dispatch.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-text-primary mb-1">Daily Charter Rate (₹/day) *</label>
                    <input
                      type="number"
                      value={form.pricePerDay}
                      onChange={(e) => updateForm({ pricePerDay: e.target.value })}
                      placeholder="e.g. 4500"
                      className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-text-primary mb-1">Refundable Security Deposit (₹)</label>
                    <input
                      type="number"
                      value={form.securityDeposit}
                      onChange={(e) => updateForm({ securityDeposit: e.target.value })}
                      placeholder="e.g. 5000 (0 for chauffeur trips)"
                      className="w-full h-11 px-3.5 rounded-xl border border-border-subtle bg-surface-raised text-sm text-text-primary focus:ring-2 focus:ring-brand-primary outline-none"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-text-secondary mt-6 leading-relaxed flex items-start gap-3">
                  <ShieldCheck className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-text-primary block mb-0.5">Commercial Verification Required:</span>
                    To protect tourists and comply with transport regulations, all new travel vehicle listings are saved as drafts and verified by our compliance team before going live on the public marketplace.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Navigation Buttons */}
          <div className="flex items-center justify-between pt-6 mt-6 border-t border-border-subtle">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="px-5 py-2.5 rounded-xl border border-border-subtle text-xs font-bold text-text-secondary hover:bg-surface-raised transition flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            ) : <div />}

            {step < TOTAL ? (
              <button
                type="button"
                onClick={handleNextStep}
                className="px-6 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold hover:bg-brand-hover transition flex items-center gap-1.5 shadow-sm"
              >
                Continue <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleSubmit(true)}
                  className="px-5 py-2.5 rounded-xl border border-border-subtle text-xs font-bold text-text-secondary hover:bg-surface-raised transition"
                >
                  Save as Draft
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => handleSubmit(false)}
                  className="px-6 py-2.5 rounded-xl bg-brand-primary text-white text-xs font-bold hover:bg-brand-hover transition shadow-sm disabled:opacity-50"
                >
                  {loading ? 'Submitting...' : 'Submit for Verification'}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </PageContainer>
  );
}
