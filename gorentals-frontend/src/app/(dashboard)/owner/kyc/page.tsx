'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Building2, Phone, Mail, MapPin, 
  Sparkles, FileUp, Loader2, 
  CheckCircle2, ArrowLeft, ShieldAlert,
  AlertCircle, ShieldCheck,
  Video, Calendar, ArrowRight, ExternalLink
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
import { KYCStepper } from '@/components/kyc/KYCStepper';
import type { StoreDetailsData } from '@/lib/kyc/types';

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
  const [realtimeConnected, setRealtimeConnected] = useState(false);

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

  // File State - Simplified to only Aadhaar Front
  const [aadhaarFront, setAadhaarFront] = useState<File | null>(null);

  // Fetch Existing KYC & Subscribe to Realtime Updates
  useEffect(() => {
    if (!user) return;
    let isSubscribed = true;

    const fetchKyc = async () => {
      try {
        const { data, error } = await supabase
          .from('owner_kyc_applications')
          .select('*')
          .eq('user_id', user.id)
          .maybeSingle();
        
        if (error) throw error;
        if (data && isSubscribed) {
          setExistingKyc(data);
          // Populate form fields
          setStoreName(data.store_name || '');
          setStorePhone(data.store_phone || '');
          setStoreEmail(data.store_email || '');
          setStoreType(data.store_type || 'CAR_BIKE_STORE');
          setAddressLine1(data.store_address_line1 || '');
          setAddressLine2(data.store_address_line2 || '');
          setCity(data.store_city || '');
          setState(data.store_state || '');
          setPincode(data.store_pincode || '');
          setFormattedAddress(data.formatted_address || '');
          setPlaceId(data.place_id || '');
          setLatitude(data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null);
          setLongitude(data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null);
          setLocality(data.locality || '');
          setLandmark(data.landmark || '');
          setMapUrl(data.map_url || '');
          setAddressSource(data.address_source || 'manual');
          setIsAddressVerified(data.is_address_verified === true);
          setProductsDescription(data.products_description || '');
          setProductsQuantitySummary(data.products_quantity_summary || '');
        } else if (!data && isSubscribed) {
          // Fallback: check server-side wizard draft
          try {
            const draftRes = await fetch('/api/owner/kyc/draft');
            if (draftRes.ok) {
              const draftJson = await draftRes.json();
              const savedStore = draftJson?.draft?.stepData?.store;
              if (savedStore && isSubscribed) {
                setStoreName(savedStore.storeName || '');
                setStorePhone(savedStore.storePhone || '');
                setStoreEmail(savedStore.storeEmail || '');
                setStoreType(savedStore.storeType || 'CAR_BIKE_STORE');
                setAddressLine1(savedStore.storeAddressLine1 || '');
                setAddressLine2(savedStore.storeAddressLine2 || '');
                setCity(savedStore.storeCity || '');
                setState(savedStore.storeState || '');
                setPincode(savedStore.storePincode || '');
                setFormattedAddress(savedStore.formattedAddress || '');
                setPlaceId(savedStore.placeId || '');
                setLatitude(savedStore.latitude !== undefined && savedStore.latitude !== null ? Number(savedStore.latitude) : null);
                setLongitude(savedStore.longitude !== undefined && savedStore.longitude !== null ? Number(savedStore.longitude) : null);
                setLocality(savedStore.locality || '');
                setLandmark(savedStore.landmark || '');
                setMapUrl(savedStore.mapUrl || '');
                setAddressSource(savedStore.addressSource || 'manual');
                setIsAddressVerified(savedStore.isAddressVerified === true);
                setProductsDescription(savedStore.productsDescription || '');
                setProductsQuantitySummary(savedStore.productsQuantitySummary || '');
              }
            }
          } catch {
            // Non-blocking draft restore
          }
        }
      } catch (err) {
        console.error('Error fetching KYC applications:', err);
      } finally {
        if (isSubscribed) setLoading(false);
      }
    };
    fetchKyc();

    // Visibility-change and interval-based real-time fallback synchronization
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && isSubscribed) {
        fetchKyc();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && isSubscribed) {
        fetchKyc();
      }
    }, 15000);

    // Supabase Realtime channel for owner_kyc_applications
    const kycChannel = supabase
      .channel(`realtime:owner_kyc_${user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'owner_kyc_applications',
          filter: `user_id=eq.${user.id}`,
        },
        (payload: any) => {
          if (!isSubscribed) return;

          if (payload.eventType === 'DELETE') {
            setExistingKyc(null);
            return;
          }

          if (payload.new) {
            const updated = payload.new as StoreKYCApplication;
            setExistingKyc(updated);

            if (payload.eventType === 'UPDATE') {
              if (updated.status === 'APPROVED') {
                toast.success('Your Store KYC has been APPROVED in real-time!', { duration: 6000 });
              } else if (updated.status === 'REJECTED') {
                toast.error(`Store KYC update: ${updated.rejection_reason || 'Application rejected'}`, { duration: 6000 });
              } else if (updated.status === 'VIDEO_CALL_SCHEDULED') {
                toast.success('A video call has been scheduled for your store verification!', { duration: 6000 });
              }
            }
          }
        }
      )
      .subscribe((status) => {
        if (!isSubscribed) return;
        if (status === 'SUBSCRIBED') {
          setRealtimeConnected(true);
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeConnected(false);
        }
      });

    // Supabase Realtime channel for user_profiles to sync profile status
    const profileChannel = supabase
      .channel(`realtime:owner_profile_${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'user_profiles',
          filter: `user_id=eq.${user.id}`,
        },
        (payload: any) => {
          if (payload.new && isSubscribed) {
            if (payload.new.kyc_status === 'APPROVED') {
              setExistingKyc((prev) => (prev ? { ...prev, status: 'APPROVED' } : prev));
            }
          }
        }
      )
      .subscribe();

    return () => {
      isSubscribed = false;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearInterval(pollInterval);
      supabase.removeChannel(kycChannel);
      supabase.removeChannel(profileChannel);
    };
  }, [user]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-muted-foreground">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
        <p className="text-sm font-medium">Loading store details...</p>
      </div>
    );
  }

  // Upload private file to supabase storage
  const uploadDoc = async (file: File, fieldName: string): Promise<string> => {
    if (!user?.id) throw new Error('User session not found. Please log in again.');
    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
    const path = `${user.id}/${fieldName}_${Date.now()}.${ext}`;
    
    const { error: uploadError } = await supabase.storage
      .from('kyc-documents')
      .upload(path, file, { upsert: true });

    if (uploadError) throw uploadError;
    return path;
  };

  const handleAadhaarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      setAadhaarFront(null);
      return;
    }

    // Zero-byte file protection
    if (file.size === 0) {
      toast.error('Uploaded file is empty. Please select a valid document.');
      e.target.value = '';
      setAadhaarFront(null);
      return;
    }

    // Size limit: 10MB
    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      toast.error('File size cannot exceed 10MB');
      e.target.value = '';
      setAadhaarFront(null);
      return;
    }

    // MIME type & extension dual validation
    const allowedMime = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    const validExts = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
    const fileExt = '.' + (file.name.split('.').pop()?.toLowerCase() || '');
    const isMimeValid = file.type ? allowedMime.includes(file.type.toLowerCase()) : false;
    const isExtValid = validExts.includes(fileExt);

    if (!isMimeValid && !isExtValid) {
      toast.error('Please upload a valid JPEG, PNG, WebP image or PDF document');
      e.target.value = '';
      setAadhaarFront(null);
      return;
    }

    setAadhaarFront(file);
    toast.success(`Selected ${file.name} (${(file.size / (1024 * 1024)).toFixed(1)}MB)`);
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
    
    if (!user?.id) {
      return toast.error('You must be logged in to submit KYC');
    }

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

    // Aadhaar checks (front only)
    if (!existingKyc?.aadhaar_front_url && !aadhaarFront) {
      return toast.error('Please upload your Aadhaar Card Front file');
    }

    setSubmitting(true);
    const toastId = toast.loading('Saving store details...');

    try {
      let aadhaarFrontUrl = existingKyc?.aadhaar_front_url || null;

      if (aadhaarFront) {
        aadhaarFrontUrl = await uploadDoc(aadhaarFront, 'aadhaar_front');
      }

      const storePayload: StoreDetailsData = {
        storeName: storeName.trim(),
        storePhone: storePhone.trim(),
        storeEmail: storeEmail.trim(),
        storeType: storeType || 'CAR_BIKE_STORE',
        storeAddressLine1: addressLine1.trim(),
        storeAddressLine2: addressLine2?.trim() || null,
        storeCity: city.trim(),
        storeState: state.trim(),
        storePincode: pincode.trim(),
        formattedAddress: formattedAddress?.trim() || null,
        placeId: placeId || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        locality: locality || null,
        landmark: landmark || addressLine2 || null,
        mapUrl: mapUrl || null,
        addressSource: addressSource || 'manual',
        isAddressVerified: isAddressVerified,
        productsDescription: productsDescription.trim(),
        productsQuantitySummary: productsQuantitySummary.trim(),
        aadhaarFrontUrl: aadhaarFrontUrl,
      };

      // Merge and save to server-side draft
      let existingStepData: any = {};
      try {
        const draftRes = await fetch('/api/owner/kyc/draft');
        if (draftRes.ok) {
          const draftJson = await draftRes.json();
          existingStepData = draftJson?.draft?.stepData || {};
        }
      } catch {
        // non-blocking
      }

      const saveRes = await fetch('/api/owner/kyc/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStep: 0,
          stepData: {
            ...existingStepData,
            store: storePayload,
          },
        }),
      });

      if (!saveRes.ok) {
        throw new Error('Failed to save store draft.');
      }

      toast.success('Store details saved. Proceeding to GST Declaration...', { id: toastId });
      router.push('/dashboard/kyc/gst');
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
      {/* 4-Step KYC Progress Stepper */}
      <KYCStepper currentStep={0} maxCompletedStep={existingKyc?.status === 'APPROVED' ? 3 : 0} />

      <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-normal pb-16">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="sm" onClick={() => router.back()} className="rounded-full">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl sm:text-3xl font-display font-black text-text-primary tracking-tight">
                  Store Details & Location
                </h1>
                {realtimeConnected && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-bold">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Live Sync
                  </span>
                )}
              </div>
              <p className="text-text-secondary text-sm mt-1 leading-relaxed">
                Step 0 of 3: Provide your rental store details, verified Google Maps physical location, and Aadhaar document.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <Building2 className="w-9 h-9 text-brand-primary hidden sm:block shrink-0" />
          </div>
        </div>

        {/* State Banner: APPROVED */}
        {existingKyc && existingKyc.status === 'APPROVED' && (
          <Card className="p-8 border-2 border-emerald-500/30 bg-emerald-50/10 dark:bg-emerald-950/10 text-center flex flex-col items-center justify-center gap-4 shadow-md rounded-3xl animate-in zoom-in-95 duration-500">
            <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="w-10 h-10" />
            </div>
            <div>
              <Typography variant="h3" className="text-text-primary font-black tracking-tight">
                Store KYC Verified & Approved!
              </Typography>
              <p className="mt-3 text-text-secondary max-w-lg leading-relaxed text-sm font-sans mx-auto">
                Your store details, physical address, and documents have been verified. Your gear listings are active and discoverable to customers across your service areas.
              </p>
            </div>

            <div className="mt-4 border border-border-subtle bg-surface-lowest rounded-2xl p-5 text-left w-full max-w-md space-y-2.5">
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-secondary">Verified Store:</span>
                <span className="font-bold text-text-primary">{existingKyc.store_name}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-secondary">Store Type:</span>
                <span className="font-bold text-text-primary">{existingKyc.store_type.replace(/_/g, ' ')}</span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-text-secondary">Physical Address:</span>
                <span className="font-bold text-text-primary truncate max-w-[220px]">{existingKyc.formatted_address || existingKyc.store_city}</span>
              </div>
              <div className="flex justify-between items-center text-xs pt-1 border-t border-border-subtle">
                <span className="text-text-secondary">Status:</span>
                <span className="inline-flex items-center gap-1 font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider text-[11px]">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Verified Store
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 justify-center mt-4">
              <Button asChild variant="primary" className="rounded-full px-6 bg-brand-primary text-white shadow-md">
                <Link href="/owner">Go to Dashboard</Link>
              </Button>
              <Button asChild variant="outline" className="rounded-full px-6 border-brand-primary/30 text-brand-primary">
                <Link href="/dashboard/listings">Manage Listings</Link>
              </Button>
            </div>
          </Card>
        )}

        {/* State Banner: VIDEO CALL SCHEDULED */}
        {existingKyc && existingKyc.status === 'VIDEO_CALL_SCHEDULED' && (
          <Card className="p-8 border-2 border-brand-primary/30 bg-brand-50/10 text-center flex flex-col items-center justify-center gap-4 shadow-md rounded-3xl animate-in zoom-in-95 duration-500">
            <div className="w-16 h-16 rounded-full bg-brand-100 dark:bg-brand-950/30 flex items-center justify-center text-brand-primary">
              <Video className="w-10 h-10" />
            </div>
            <div>
              <Typography variant="h3" className="text-text-primary font-black tracking-tight">
                Live Video Call Verification Scheduled!
              </Typography>
              <p className="mt-3 text-text-secondary max-w-lg leading-relaxed text-sm font-sans mx-auto">
                Our trust & safety team has scheduled a live video inspection to certify your store and equipment inventory.
              </p>
            </div>

            <div className="mt-4 border border-border-subtle bg-surface-lowest rounded-2xl p-5 text-left w-full max-w-md space-y-3">
              {existingKyc.video_call_scheduled_at && (
                <div className="flex items-center gap-2 text-xs text-text-primary">
                  <Calendar className="w-4 h-4 text-brand-primary shrink-0" />
                  <span><strong>Scheduled Time:</strong> {new Date(existingKyc.video_call_scheduled_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                </div>
              )}
              {existingKyc.video_call_link && (
                <div className="pt-2">
                  <a
                    href={existingKyc.video_call_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-primary text-white rounded-xl text-xs font-bold hover:bg-brand-primary/90 transition shadow-sm"
                  >
                    <Video className="w-3.5 h-3.5" />
                    Join Video Verification Session
                    <ExternalLink className="w-3 h-3 ml-1" />
                  </a>
                </div>
              )}
              <p className="text-xs text-text-secondary pt-2 border-t border-border-subtle">
                <strong>Important:</strong> Please be present at your registered store location ({existingKyc.store_address_line1}) for the scheduled video verification call.
              </p>
            </div>

            <Button asChild variant="outline" className="rounded-full mt-4 px-6 border-brand-primary/20 text-brand-primary">
              <Link href="/owner">Go to Dashboard</Link>
            </Button>
          </Card>
        )}

        {/* State Banner: SUBMITTED (Matches exact test contract) */}
        {existingKyc && existingKyc.status === 'SUBMITTED' && (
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
                <li>Aadhaar Card Front (Uploaded & encrypted)</li>
              </ul>
            </div>
            
            <Button asChild variant="outline" className="rounded-full mt-4 px-6 border-brand-primary/20 text-brand-primary">
              <Link href="/owner">Go to Dashboard</Link>
            </Button>
          </Card>
        )}

        {/* State Banner: REJECTED */}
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

        {/* KYC Filling Form */}
        {showForm && (
          <form onSubmit={handleSubmit} className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-28 sm:pb-0">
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

            {/* Verification Document - Simplified Single Document Upload */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <FileUp className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Verification Document</Typography>
              </div>

              <div className="max-w-md mx-auto w-full">
                {/* Aadhaar Front */}
                <div className="border border-dashed border-border rounded-2xl p-6 flex flex-col gap-3 justify-center items-center text-center bg-surface-lowest">
                  <FileUp className="w-8 h-8 text-brand-primary opacity-60" />
                  <div>
                    <h5 className="text-xs font-bold text-text-primary">Aadhaar Card Front *</h5>
                    <p className="text-xs text-text-secondary mt-1">JPEG/PNG/WebP/PDF (Max 10MB)</p>
                  </div>

                  {existingKyc?.aadhaar_front_url && !aadhaarFront && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 text-xs font-semibold border border-emerald-500/20">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Document on File</span>
                    </div>
                  )}

                  {aadhaarFront && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-50 dark:bg-brand-950/30 text-brand-primary text-xs font-semibold border border-brand-primary/20">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span className="truncate max-w-[200px]">{aadhaarFront.name}</span>
                    </div>
                  )}

                  <input
                    id="aadhaar-front"
                    aria-label="Aadhaar Card Front"
                    type="file"
                    required={!existingKyc?.aadhaar_front_url}
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleAadhaarChange}
                    className="text-xs text-text-secondary file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:text-xs file:font-semibold file:bg-brand-50 file:text-brand-primary file:cursor-pointer hover:file:bg-brand-100 cursor-pointer"
                  />
                  {existingKyc?.aadhaar_front_url && (
                    <p className="text-[11px] text-text-tertiary">Select a file only if you wish to replace your current document.</p>
                  )}
                </div>
              </div>
            </Card>

            {/* Actions (Desktop & Mobile Sticky Action Bar) */}
            <div className="pt-4">
              {/* Desktop Action Bar */}
              <div className="hidden sm:flex gap-4 items-center justify-end">
                <Button asChild variant="outline" className="rounded-full px-6">
                  <Link href="/owner">Cancel</Link>
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  className="rounded-full px-8 bg-brand-primary text-white shadow-md font-semibold active:scale-95 duration-100 flex items-center gap-2"
                >
                  <span>Next: GST Declaration</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </div>

              {/* Mobile Sticky Bottom Action Bar */}
              <div className="sm:hidden fixed bottom-0 left-0 right-0 p-4 pb-safe bg-surface-base/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-border-subtle z-50 flex items-center justify-between gap-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
                <Button asChild variant="outline" size="sm" className="rounded-full px-5 min-h-[44px] text-xs font-semibold">
                  <Link href="/owner">Cancel</Link>
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={submitting}
                  className="rounded-full px-6 min-h-[44px] text-xs font-bold bg-brand-primary text-white shadow-md flex items-center gap-1.5"
                >
                  <span>Next: GST Declaration</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </form>
        )}
      </div>
    </PageContainer>
  );
}
