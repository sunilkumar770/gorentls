'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Building2, Phone, Mail, MapPin, 
  Sparkles, KeyRound, FileUp, Loader2, 
  CheckCircle2, ArrowLeft, ShieldAlert,
  Eye, EyeOff, AlertCircle
} from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Typography } from '@/components/ui/Typography';
import { PageContainer } from '@/components/layout/PageContainer';
import Link from 'next/link';
import { VerifiedAddressField } from '@/components/maps/VerifiedAddressField';
import { validateVerifiedAddress } from '@/lib/addressValidation';
import type { VerifiedAddress } from '@/types';

const STORE_TYPES = [
  { value: 'CAR_BIKE_STORE', label: 'Car & Bike Rental Store' },
  { value: 'CAMERA_STORE', label: 'Camera Rental Store' },
  { value: 'EVENT_STORE', label: 'Parties & Events Store' },
  { value: 'OTHER', label: 'Other Rental Store' },
];

interface StoreKYCApplication {
  id: string;
  user_id: string;
  store_name: string;
  store_phone: string;
  store_email: string;
  store_type: string;
  store_address_line1: string;
  store_address_line2: string | null;
  store_city: string;
  store_state: string;
  store_pincode: string;
  formatted_address?: string | null;
  place_id?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locality?: string | null;
  landmark?: string | null;
  map_url?: string | null;
  address_source?: string | null;
  is_address_verified?: boolean;
  address_verified_at?: string | null;
  products_description: string;
  products_quantity_summary: string;
  passkey: string;
  aadhaar_front_url: string | null;
  aadhaar_back_url: string | null;
  store_bill_url: string | null;
  store_photo_url: string | null;
  status: 'SUBMITTED' | 'VIDEO_CALL_SCHEDULED' | 'APPROVED' | 'REJECTED';
  video_call_scheduled_at: string | null;
  video_call_link: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
}

export default function OwnerKYCPage() {
  const { user } = useAuth();
  const router = useRouter();
  
  const [submitting, setSubmitting] = useState(false);
  const [existingKyc, setExistingKyc] = useState<StoreKYCApplication | null>(null);
  const [loading, setLoading] = useState(true);

  // Form State
  const [storeName, setStoreName] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeEmail, setStoreEmail] = useState('');
  const [storeType, setStoreType] = useState('CAR_BIKE_STORE');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locality, setLocality] = useState('');
  const [landmark, setLandmark] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [addressSource, setAddressSource] = useState('manual');
  const [isAddressVerified, setIsAddressVerified] = useState(false);
  const [productsDescription, setProductsDescription] = useState('');
  const [productsQuantitySummary, setProductsQuantitySummary] = useState('');
  const [passkey, setPasskey] = useState('');
  const [showPasskey, setShowPasskey] = useState(false);

  // Files State
  const [aadhaarFront, setAadhaarFront] = useState<File | null>(null);
  const [aadhaarBack, setAadhaarBack] = useState<File | null>(null);
  const [storeBill, setStoreBill] = useState<File | null>(null);
  const [storePhoto, setStorePhoto] = useState<File | null>(null);

  // Fetch Existing KYC
  useEffect(() => {
    if (!user) return;
    const fetchKyc = async () => {
      try {
        const { data, error } = await supabase
          .from('owner_kyc_applications')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        
        if (error) throw error;
        if (data) {
          setExistingKyc(data);
          // Populate fields
          setStoreName(data.store_name);
          setStorePhone(data.store_phone);
          setStoreEmail(data.store_email);
          setStoreType(data.store_type);
          setAddressLine1(data.store_address_line1);
          setAddressLine2(data.store_address_line2 || '');
          setCity(data.store_city);
          setState(data.store_state);
          setPincode(data.store_pincode);
          setFormattedAddress(data.formatted_address || '');
          setPlaceId(data.place_id || '');
          setLatitude(data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null);
          setLongitude(data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null);
          setLocality(data.locality || '');
          setLandmark(data.landmark || '');
          setMapUrl(data.map_url || '');
          setAddressSource(data.address_source || 'manual');
          setIsAddressVerified(data.is_address_verified === true);
          setProductsDescription(data.products_description);
          setProductsQuantitySummary(data.products_quantity_summary);
        }
      } catch (err) {
        console.error('Error fetching KYC applications:', err);
      } finally {
        setLoading(false);
      }
    };
    fetchKyc();
  }, [user]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-muted-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading store details...</p>
      </div>
    );
  }

  // Upload private file to supabase
  const uploadDoc = async (file: File, fieldName: string): Promise<string> => {
    const ext = file.name.split('.').pop();
    const path = `${user?.id}/${fieldName}_${Date.now()}.${ext}`;
    
    const { error: uploadError } = await supabase.storage
      .from('kyc-documents')
      .upload(path, file, { upsert: true });

    if (uploadError) throw uploadError;
    return path;
  };

  const handleAddressChange = (addr: VerifiedAddress) => {
    setAddressLine1(addr.addressLine);
    setAddressLine2(addr.addressLine2 || '');
    setCity(addr.city);
    setState(addr.state);
    setPincode(addr.postalCode);
    setFormattedAddress(addr.formattedAddress);
    setPlaceId(addr.placeId);
    setLatitude(addr.lat || null);
    setLongitude(addr.lng || null);
    setLocality(addr.locality);
    setLandmark(addr.landmark || addr.addressLine2 || '');
    setMapUrl(addr.mapUrl || '');
    setAddressSource(addr.source);
    setIsAddressVerified(addr.isVerified);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    // Strict Validations
    if (!storeName.trim()) return toast.error('Store Name is required');
    if (!storePhone.trim()) return toast.error('Store Phone is required');
    if (!storeEmail.trim()) return toast.error('Store Email is required');
    
    // Validate Physical Store Address
    const addressValidation = validateVerifiedAddress({
      addressLine: addressLine1,
      city,
      state,
      postalCode: pincode,
      lat: latitude || 0,
      lng: longitude || 0,
      isVerified: isAddressVerified,
    }, { requirePostalCode: true, requireVerification: true });

    if (!addressValidation.isValid) {
      return toast.error(addressValidation.error || 'Please verify your store physical address on Google Maps');
    }

    if (!productsDescription.trim()) return toast.error('Description of items is required');
    if (!productsQuantitySummary.trim()) return toast.error('Quantity summary is required');
    
    // Passkey regex check
    const passkeyRegex = /^[0-9]{6}$/;
    if (!passkeyRegex.test(passkey)) {
      return toast.error('Passkey must be exactly 6 numeric digits');
    }

    // Aadhaar checks
    if (!existingKyc && (!aadhaarFront || !aadhaarBack)) {
      return toast.error('Please upload both Aadhaar Front and Back files');
    }

    setSubmitting(true);
    const toastId = toast.loading('Uploading files & submitting application...');

    try {
      let aadhaarFrontUrl = existingKyc?.aadhaar_front_url || null;
      let aadhaarBackUrl = existingKyc?.aadhaar_back_url || null;
      let storeBillUrl = existingKyc?.store_bill_url || null;
      let storePhotoUrl = existingKyc?.store_photo_url || null;

      if (aadhaarFront) {
        aadhaarFrontUrl = await uploadDoc(aadhaarFront, 'aadhaar_front');
      }
      if (aadhaarBack) {
        aadhaarBackUrl = await uploadDoc(aadhaarBack, 'aadhaar_back');
      }
      if (storeBill) {
        storeBillUrl = await uploadDoc(storeBill, 'store_bill');
      }
      if (storePhoto) {
        storePhotoUrl = await uploadDoc(storePhoto, 'store_photo');
      }

      const payload = {
        user_id: user?.id,
        store_name: storeName,
        store_phone: storePhone,
        store_email: storeEmail,
        store_type: storeType,
        store_address_line1: addressLine1,
        store_address_line2: addressLine2 || null,
        store_city: city,
        store_state: state,
        store_pincode: pincode,
        formatted_address: formattedAddress || null,
        place_id: placeId || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        locality: locality || null,
        landmark: landmark || addressLine2 || null,
        map_url: mapUrl || null,
        address_source: addressSource || 'manual',
        is_address_verified: isAddressVerified,
        address_verified_at: isAddressVerified ? new Date().toISOString() : null,
        products_description: productsDescription,
        products_quantity_summary: productsQuantitySummary,
        passkey: passkey,
        aadhaar_front_url: aadhaarFrontUrl,
        aadhaar_back_url: aadhaarBackUrl,
        store_bill_url: storeBillUrl,
        store_photo_url: storePhotoUrl,
        status: 'SUBMITTED',
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('owner_kyc_applications')
        .upsert(payload, { onConflict: 'user_id' })
        .select()
        .single();

      if (error) throw error;
      
      // Update local profile status
      await supabase
        .from('user_profiles')
        .update({ kyc_status: 'SUBMITTED' })
        .eq('user_id', user?.id);

      setExistingKyc(data);
      toast.success('KYC application submitted successfully!', { id: toastId });
    } catch (err: unknown) {
      console.error(err);
      const errMsg = err instanceof Error ? err.message : 'Submission failed. Please try again.';
      toast.error(errMsg, { id: toastId });
    } finally {
      setSubmitting(false);
    }
  };

  const showForm = !existingKyc || existingKyc.status === 'REJECTED';

  return (
    <PageContainer>
      <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-normal pb-16">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-5">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={() => router.back()} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <h1 className="text-3xl font-display font-black text-text-primary tracking-tight">
                Store Verification KYC
              </h1>
              <p className="text-text-secondary text-sm mt-1 leading-relaxed">
                Complete store verification to unlock verified listings and secure rental payouts.
              </p>
            </div>
          </div>
          <Building2 className="w-10 h-10 text-brand-primary hidden sm:block" />
        </div>

        {/* State Banners */}
        {existingKyc && !showForm && (
          <Card className="p-8 border-2 border-brand-200/50 bg-brand-50/5 text-center flex flex-col items-center justify-center gap-4 shadow-md rounded-3xl animate-in zoom-in-95 duration-500">
            <CheckCircle2 className="w-16 h-16 text-brand-primary animate-pulse" />
            <div>
              <Typography variant="h3" className="text-text-primary font-black tracking-tight">
                Store KYC Submitted successfully!
              </Typography>
              <p className="mt-3 text-text-secondary max-w-lg leading-relaxed text-sm font-sans mx-auto">
                Within <strong>48 hours</strong>, we will contact you on your registered details to conduct a brief video call verification. 
                Please keep your products visible and be present inside the store during the verification call.
              </p>
            </div>

            <div className="mt-6 border border-border-subtle bg-surface-lowest rounded-2xl p-5 text-left w-full max-w-md space-y-3">
              <h4 className="text-xs font-bold text-text-primary uppercase tracking-wider">Required Document Checklist:</h4>
              <ul className="text-xs text-text-secondary space-y-2 font-sans list-disc list-inside">
                <li>Aadhaar Card (Mandatory document)</li>
                <li>Electricity/Store utility bill (Optional, but accelerates verification)</li>
                <li>6-digit verification passkey chosen below</li>
              </ul>
            </div>
            
            <Button asChild variant="outline" className="rounded-full mt-4 px-6 border-brand-primary/20 text-brand-primary">
              <Link href="/owner">Go to Dashboard</Link>
            </Button>
          </Card>
        )}

        {/* Existing Application Rejected Header */}
        {existingKyc && existingKyc.status === 'REJECTED' && (
          <div className="bg-red-50 dark:bg-red-950/10 border-2 border-red-200 dark:border-red-900/30 rounded-3xl p-6 shadow-sm flex gap-4 items-start animate-in slide-in-from-top-4">
            <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <Typography variant="h4" className="text-red-700 dark:text-red-400 font-bold">
                Application Rejected — Please Reapply
              </Typography>
              <p className="mt-1 text-sm text-red-600 dark:text-red-400 font-sans leading-relaxed">
                Reason: <span className="font-bold">{existingKyc.rejection_reason || 'Verification criteria not met.'}</span>
              </p>
            </div>
          </div>
        )}

        {/* Form Container */}
        {showForm && (
          <form onSubmit={handleSubmit} className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
            {/* Store Information */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <Building2 className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Store Details</Typography>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-name" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Name *</label>
                  <input id="kyc-store-name" type="text" required value={storeName} onChange={(e) => setStoreName(e.target.value)}
                    className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                    placeholder="e.g. Hyderabad Premium Wheels" />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-phone" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Contact Number *</label>
                  <div className="relative">
                    <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint" />
                    <input id="kyc-store-phone" type="tel" required value={storePhone} onChange={(e) => setStorePhone(e.target.value)}
                      className="w-full h-11 pl-10 pr-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                      placeholder="e.g. +91 98765 43210" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-email" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Email Address *</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint" />
                    <input id="kyc-store-email" type="email" required value={storeEmail} onChange={(e) => setStoreEmail(e.target.value)}
                      className="w-full h-11 pl-10 pr-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                      placeholder="e.g. sales@yourstore.com" />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-type" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Rental Type *</label>
                  <select id="kyc-store-type" value={storeType} onChange={(e) => setStoreType(e.target.value)}
                    className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary cursor-pointer">
                    {STORE_TYPES.map(type => (
                      <option key={type.value} value={type.value}>{type.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            </Card>

            {/* Store Address */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <MapPin className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Store Physical Address</Typography>
              </div>

              <VerifiedAddressField
                value={{
                  addressLine: addressLine1,
                  addressLine2: addressLine2,
                  city: city,
                  state: state,
                  postalCode: pincode,
                  formattedAddress: formattedAddress,
                  placeId: placeId,
                  lat: latitude || 0,
                  lng: longitude || 0,
                  locality: locality,
                  landmark: landmark || addressLine2,
                  mapUrl: mapUrl,
                  source: (addressSource as any) || 'manual',
                  isVerified: isAddressVerified,
                }}
                onChange={handleAddressChange}
                requirePostalCode={true}
                showDetectLocation={true}
                alwaysShowDetect={true}
                showAddressLine2={true}
                addressLabel="Store Address Line 1 *"
                addressPlaceholder="Building No, Street Name, Floor"
              />
            </Card>

            {/* Inventory Description */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <Sparkles className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Products & Inventory</Typography>
              </div>

              <div className="space-y-6">
                <div className="space-y-1.5">
                  <label htmlFor="kyc-products-desc" className="text-xs font-bold text-text-secondary uppercase tracking-wider">What items do you rent out? *</label>
                  <textarea id="kyc-products-desc" required rows={4} value={productsDescription} onChange={(e) => setProductsDescription(e.target.value)}
                    className="w-full p-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary resize-none"
                    placeholder="Briefly describe the categories and specifications of your catalog..." />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-units-summary" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Total Units Summary *</label>
                  <input id="kyc-units-summary" type="text" required value={productsQuantitySummary} onChange={(e) => setProductsQuantitySummary(e.target.value)}
                    className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                    placeholder="e.g. Cars: 5, Bikes: 10 or Total Units: 25" />
                </div>
              </div>
            </Card>

            {/* Secure Call Passkey */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl border-2 border-brand-200/30">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <KeyRound className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Secure Call Passkey</Typography>
              </div>

              <div className="space-y-4">
                <div className="space-y-1.5 w-full max-w-sm">
                  <label htmlFor="kyc-passkey" className="text-xs font-bold text-text-secondary uppercase tracking-wider">6-Digit Secure Passkey *</label>
                  <div className="relative">
                    <input 
                      id="kyc-passkey"
                      type={showPasskey ? "text" : "password"} 
                      required 
                      maxLength={6} 
                      pattern="^[0-9]{6}$" 
                      value={passkey} 
                      onChange={(e) => setPasskey(e.target.value)}
                      className="w-full h-11 pl-4 pr-12 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary tracking-widest text-center font-mono font-bold"
                      placeholder="••••••" 
                    />
                    <button
                      type="button"
                      onClick={() => setShowPasskey(!showPasskey)}
                      aria-label={showPasskey ? "Hide passkey" : "Show passkey"}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 p-2 text-text-faint hover:text-text-secondary transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary rounded-lg min-h-[44px] min-w-[44px] flex items-center justify-center"
                      title={showPasskey ? "Hide passkey" : "Show passkey"}
                    >
                      {showPasskey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-text-secondary font-sans leading-relaxed flex items-start gap-1.5">
                  <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <span><span className="font-semibold text-text-primary">User Hint:</span> We will ask you to read out this exact 6-digit numeric passkey during the live video verification call to certify your identity. Keep this code completely secure and do not share it with anyone else.</span>
                </p>
              </div>
            </Card>

            {/* Verification Documents */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <FileUp className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Verification Documents</Typography>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                {/* Aadhaar Front */}
                <div className="border border-dashed border-border rounded-2xl p-5 flex flex-col gap-3 justify-center items-center text-center bg-surface-lowest">
                  <FileUp className="w-8 h-8 text-brand-primary opacity-60" />
                  <div>
                    <h5 className="text-xs font-bold text-text-primary">Aadhaar Card Front *</h5>
                    <p className="text-xs text-text-secondary mt-1">JPEG/PNG/PDF (Max 5MB)</p>
                  </div>
                  <input id="aadhaar-front" aria-label="Aadhaar Card Front" type="file" required={!existingKyc} accept="image/*,application/pdf" onChange={(e) => setAadhaarFront(e.target.files?.[0] || null)}
                    className="text-xs text-text-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-brand-50 file:text-brand-primary file:cursor-pointer hover:file:bg-brand-100 cursor-pointer" />
                </div>

                {/* Aadhaar Back */}
                <div className="border border-dashed border-border rounded-2xl p-5 flex flex-col gap-3 justify-center items-center text-center bg-surface-lowest">
                  <FileUp className="w-8 h-8 text-brand-primary opacity-60" />
                  <div>
                    <h5 className="text-xs font-bold text-text-primary">Aadhaar Card Back *</h5>
                    <p className="text-xs text-text-secondary mt-1">JPEG/PNG/PDF (Max 5MB)</p>
                  </div>
                  <input id="aadhaar-back" aria-label="Aadhaar Card Back" type="file" required={!existingKyc} accept="image/*,application/pdf" onChange={(e) => setAadhaarBack(e.target.files?.[0] || null)}
                    className="text-xs text-text-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-brand-50 file:text-brand-primary file:cursor-pointer hover:file:bg-brand-100 cursor-pointer" />
                </div>

                {/* Current Store Bill */}
                <div className="border border-dashed border-border rounded-2xl p-5 flex flex-col gap-3 justify-center items-center text-center bg-surface-lowest">
                  <FileUp className="w-8 h-8 text-brand-primary opacity-60" />
                  <div>
                    <h5 className="text-xs font-bold text-text-primary">Current Store/Electricity Bill</h5>
                    <p className="text-xs text-text-secondary mt-1">Optional · JPEG/PNG/PDF (Max 5MB)</p>
                  </div>
                  <input id="store-bill" aria-label="Current Store or Electricity Bill" type="file" accept="image/*,application/pdf" onChange={(e) => setStoreBill(e.target.files?.[0] || null)}
                    className="text-xs text-text-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-brand-50 file:text-brand-primary file:cursor-pointer hover:file:bg-brand-100 cursor-pointer" />
                </div>

                {/* Store Photo */}
                <div className="border border-dashed border-border rounded-2xl p-5 flex flex-col gap-3 justify-center items-center text-center bg-surface-lowest">
                  <FileUp className="w-8 h-8 text-brand-primary opacity-60" />
                  <div>
                    <h5 className="text-xs font-bold text-text-primary">Store Front/Interior Photo</h5>
                    <p className="text-xs text-text-secondary mt-1">Optional · JPEG/PNG/PDF (Max 5MB)</p>
                  </div>
                  <input id="store-photo" aria-label="Store Front or Interior Photo" type="file" accept="image/*,application/pdf" onChange={(e) => setStorePhoto(e.target.files?.[0] || null)}
                    className="text-xs text-text-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-brand-50 file:text-brand-primary file:cursor-pointer hover:file:bg-brand-100 cursor-pointer" />
                </div>
              </div>
            </Card>

            {/* Actions */}
            <div className="flex gap-4 items-center justify-end">
              <Button asChild variant="outline" className="rounded-full px-6">
                <Link href="/owner/listings">Cancel</Link>
              </Button>
              <Button type="submit" variant="primary" loading={submitting} className="rounded-full px-8 bg-brand-primary text-white shadow-md font-semibold active:scale-95 duration-100">
                Submit KYC Application
              </Button>
            </div>
          </form>
        )}
      </div>
    </PageContainer>
  );
}
