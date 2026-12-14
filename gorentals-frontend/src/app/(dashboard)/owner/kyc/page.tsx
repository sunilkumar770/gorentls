'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Building2, Phone, Mail, MapPin, 
  Sparkles, FileUp, Loader2, 
  CheckCircle2, ArrowLeft, ShieldAlert,
  AlertCircle, ShieldCheck,
  Video, Calendar, ArrowRight, ExternalLink,
  Save, RefreshCw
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
import { cn } from '@/lib/utils';

const LOCAL_STORE_DRAFT_KEY = 'gorentls_kyc_store_draft_backup';

const STORE_TYPES = [
  { value: 'CAR_BIKE_STORE', label: 'Car & Bike Rental Fleet' },
  { value: 'TRAVEL_AGENCY', label: 'Travel Agency & Tour Operator' },
  { value: 'COMMERCIAL_FLEET', label: 'Commercial Fleet Operator (Bus & Tempo)' },
  { value: 'OTHER', label: 'Other Fleet / Vehicle Rental Provider' },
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
  status: 'SUBMITTED' | 'VIDEO_CALL_SCHEDULED' | 'CHANGES_REQUESTED' | 'APPROVED' | 'REJECTED';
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
  const [savingDraftOnly, setSavingDraftOnly] = useState(false);
  const [existingKyc, setExistingKyc] = useState<StoreKYCApplication | null>(null);
  const [loading, setLoading] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  // Draft Sync & Backup State
  const [draftSyncStatus, setDraftSyncStatus] = useState<'idle' | 'saved_cloud' | 'saved_local' | 'error'>('idle');
  const [draftSyncMessage, setDraftSyncMessage] = useState<string | null>(null);

  // Form State
  const [storeName, setStoreName] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeEmail, setStoreEmail] = useState('');
  const [storeType, setStoreType] = useState('CAR_BIKE_STORE');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [formattedAddress, setFormattedAddress] = useState('');
  const [placeId, setPlaceId] = useState('');
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [locality, setLocality] = useState('');
  const [mapUrl, setMapUrl] = useState('');
  const [addressSource, setAddressSource] = useState('manual');
  const [isAddressVerified, setIsAddressVerified] = useState(false);
  const [productsDescription, setProductsDescription] = useState('');
  const [productsQuantitySummary, setProductsQuantitySummary] = useState('');

  // File State - Simplified to only Aadhaar Front
  const [aadhaarFront, setAadhaarFront] = useState<File | null>(null);

  // Helper to populate form fields from a store payload
  const populateStoreFields = (store: Partial<StoreDetailsData>) => {
    if (store.storeName !== undefined) setStoreName(store.storeName);
    if (store.storePhone !== undefined) setStorePhone(store.storePhone);
    if (store.storeEmail !== undefined) setStoreEmail(store.storeEmail);
    if (store.storeType !== undefined) setStoreType(store.storeType);
    if (store.storeAddressLine1 !== undefined) setAddressLine1(store.storeAddressLine1);
    if (store.storeCity !== undefined) setCity(store.storeCity);
    if (store.storeState !== undefined) setState(store.storeState);
    if (store.storePincode !== undefined) setPincode(store.storePincode);
    if (store.formattedAddress !== undefined) setFormattedAddress(store.formattedAddress || '');
    if (store.placeId !== undefined) setPlaceId(store.placeId || '');
    if (store.latitude !== undefined && store.latitude !== null) setLatitude(Number(store.latitude));
    if (store.longitude !== undefined && store.longitude !== null) setLongitude(Number(store.longitude));
    if (store.locality !== undefined) setLocality(store.locality || '');
    if (store.mapUrl !== undefined) setMapUrl(store.mapUrl || '');
    if (store.addressSource !== undefined) setAddressSource(store.addressSource || 'manual');
    if (store.isAddressVerified !== undefined) setIsAddressVerified(store.isAddressVerified === true);
    if (store.productsDescription !== undefined) setProductsDescription(store.productsDescription);
    if (store.productsQuantitySummary !== undefined) setProductsQuantitySummary(store.productsQuantitySummary);
  };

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
          setStoreName(data.store_name || '');
          setStorePhone(data.store_phone || '');
          setStoreEmail(data.store_email || '');
          setStoreType(data.store_type || 'CAR_BIKE_STORE');
          setAddressLine1(data.store_address_line1 || '');
          setCity(data.store_city || '');
          setState(data.store_state || '');
          setPincode(data.store_pincode || '');
          setFormattedAddress(data.formatted_address || '');
          setPlaceId(data.place_id || '');
          setLatitude(data.latitude !== undefined && data.latitude !== null ? Number(data.latitude) : null);
          setLongitude(data.longitude !== undefined && data.longitude !== null ? Number(data.longitude) : null);
          setLocality(data.locality || '');
          setMapUrl(data.map_url || '');
          setAddressSource(data.address_source || 'manual');
          setIsAddressVerified(data.is_address_verified === true);
          setProductsDescription(data.products_description || '');
          setProductsQuantitySummary(data.products_quantity_summary || '');
        } else if (!data && isSubscribed) {
          // Fallback: check server-side wizard draft
          let serverDraftLoaded = false;
          try {
            const draftRes = await fetch('/api/owner/kyc/draft');
            if (draftRes.ok) {
              const draftJson = await draftRes.json().catch(() => ({}));
              const savedStore = draftJson?.draft?.stepData?.store;
              if (savedStore && isSubscribed) {
                populateStoreFields(savedStore);
                serverDraftLoaded = true;
                setDraftSyncStatus('saved_cloud');
              }
            }
          } catch {
            // Non-blocking server draft check
          }

          // Fallback to local storage draft backup if server had no data
          if (!serverDraftLoaded && typeof window !== 'undefined') {
            try {
              const localBackup = localStorage.getItem(LOCAL_STORE_DRAFT_KEY);
              if (localBackup && isSubscribed) {
                const parsed = JSON.parse(localBackup);
                if (parsed && parsed.storeName) {
                  populateStoreFields(parsed);
                  setDraftSyncStatus('saved_local');
                  toast('Restored unsaved draft from your browser storage', { icon: '💾' });
                }
              }
            } catch (err) {
              console.warn('Failed to restore local draft backup:', err);
            }
          }
        }
      } catch (err) {
        console.error('Error fetching KYC applications:', err);
      } finally {
        if (isSubscribed) setLoading(false);
      }
    };
    fetchKyc();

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

    if (file.size === 0) {
      toast.error('Uploaded file is empty. Please select a valid document.');
      e.target.value = '';
      setAadhaarFront(null);
      return;
    }

    const MAX_SIZE = 10 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      toast.error('File size cannot exceed 10MB');
      e.target.value = '';
      setAadhaarFront(null);
      return;
    }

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
    setCity(addr.city);
    setState(addr.state);
    setPincode(addr.postalCode);
    setFormattedAddress(addr.formattedAddress);
    setPlaceId(addr.placeId);
    setLatitude(addr.lat || null);
    setLongitude(addr.lng || null);
    setLocality(addr.locality);
    setMapUrl(addr.mapUrl || '');
    setAddressSource(addr.source);
    setIsAddressVerified(addr.isVerified);
  };

  // Helper to scroll smoothly to the first failing element
  const scrollToField = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const focusable = el.matches('input, textarea, select') ? el : el.querySelector('input, textarea, select');
      if (focusable && typeof (focusable as HTMLElement).focus === 'function') {
        (focusable as HTMLElement).focus();
      }
    }
  };

  // Custom JS Form Validation
  const validateForm = (): boolean => {
    if (!storeName.trim()) {
      toast.error('Store Name is required');
      scrollToField('kyc-store-name');
      return false;
    }

    if (!storePhone.trim()) {
      toast.error('Store Contact Number is required');
      scrollToField('kyc-store-phone');
      return false;
    }

    const cleanedPhone = storePhone.replace(/\D/g, '');
    if (cleanedPhone.length < 10) {
      toast.error('Please enter a valid 10-digit phone number');
      scrollToField('kyc-store-phone');
      return false;
    }

    if (!storeEmail.trim()) {
      toast.error('Store Email is required');
      scrollToField('kyc-store-email');
      return false;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(storeEmail.trim())) {
      toast.error('Please enter a valid email address');
      scrollToField('kyc-store-email');
      return false;
    }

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
      toast.error(addressValidation.error || 'Please verify your store physical address on Google Maps');
      scrollToField('kyc-address-card');
      return false;
    }

    if (!productsDescription.trim()) {
      toast.error('Description of items is required');
      scrollToField('kyc-products-desc');
      return false;
    }

    if (!productsQuantitySummary.trim()) {
      toast.error('Quantity summary is required');
      scrollToField('kyc-units-summary');
      return false;
    }

    // Aadhaar checks (front only)
    if (!existingKyc?.aadhaar_front_url && !aadhaarFront) {
      toast.error('Please upload your Aadhaar Card Front document');
      scrollToField('aadhaar-front');
      return false;
    }

    return true;
  };

  // Unified Draft & Submission Handler
  const handleSaveOrProceed = async (proceedToNext: boolean) => {
    if (!user?.id) {
      return toast.error('You must be logged in to submit KYC');
    }

    // When advancing to next step, execute full validation
    if (proceedToNext) {
      const isValid = validateForm();
      if (!isValid) return;
      setSubmitting(true);
    } else {
      setSavingDraftOnly(true);
    }

    const toastId = toast.loading(proceedToNext ? 'Saving store details...' : 'Saving draft...');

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
        storeCity: city.trim(),
        storeState: state.trim(),
        storePincode: pincode.trim(),
        formattedAddress: formattedAddress?.trim() || null,
        placeId: placeId || null,
        latitude: latitude ?? null,
        longitude: longitude ?? null,
        locality: locality || null,
        mapUrl: mapUrl || null,
        addressSource: addressSource || 'manual',
        isAddressVerified: isAddressVerified,
        productsDescription: productsDescription.trim(),
        productsQuantitySummary: productsQuantitySummary.trim(),
        aadhaarFrontUrl: aadhaarFrontUrl,
      };

      // 1. Immediately backup to local storage
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(LOCAL_STORE_DRAFT_KEY, JSON.stringify(storePayload));
        } catch (e) {
          console.warn('localStorage backup failed:', e);
        }
      }

      // 2. Fetch existing cloud draft to merge
      let existingStepData: any = {};
      try {
        const draftRes = await fetch('/api/owner/kyc/draft');
        if (draftRes.ok) {
          const draftJson = await draftRes.json().catch(() => ({}));
          existingStepData = draftJson?.draft?.stepData || {};
        }
      } catch {
        // non-blocking
      }

      // Reconcile with local backups for GST and Payout if cloud draft is missing them
      if (typeof window !== 'undefined') {
        if (!existingStepData.gst) {
          const localGst = localStorage.getItem('gorentls_kyc_gst_draft_backup');
          if (localGst) {
            try { existingStepData.gst = JSON.parse(localGst); } catch {}
          }
        }
        if (!existingStepData.payout) {
          const localPayout = localStorage.getItem('gorentls_kyc_payout_draft_backup');
          if (localPayout) {
            try { existingStepData.payout = JSON.parse(localPayout); } catch {}
          }
        }
      }

      // 3. Persist to server draft API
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

      if (saveRes.ok) {
        setDraftSyncStatus('saved_cloud');
        setDraftSyncMessage(null);

        if (proceedToNext) {
          toast.success('Store details saved. Proceeding to GST Declaration...', { id: toastId });
          router.push('/dashboard/kyc/gst');
        } else {
          toast.success('Draft saved to cloud!', { id: toastId });
        }
      } else {
        const errJson = await saveRes.json().catch(() => ({}));
        const isTablePending = errJson?.code === 'TABLE_NOT_FOUND' || saveRes.status === 503;
        
        setDraftSyncStatus('saved_local');
        setDraftSyncMessage(
          isTablePending
            ? 'Database draft table provisioning is in progress. Your details are safely backed up on this device.'
            : 'Could not connect to cloud draft storage. Your details are saved locally.'
        );

        if (proceedToNext) {
          // Graceful continuity: Local draft is saved, proceed without trapping user
          toast.success('Store details saved locally. Proceeding to GST Declaration...', { id: toastId });
          router.push('/dashboard/kyc/gst');
        } else {
          toast('Draft saved locally on this device.', { id: toastId, icon: '💾' });
        }
      }
    } catch (err: unknown) {
      console.error('Draft/submission error:', err);
      // Fallback: Ensure data is saved in local storage
      setDraftSyncStatus('saved_local');
      setDraftSyncMessage('Network error occurred. Your draft is preserved on this device.');
      
      if (proceedToNext) {
        toast.success('Store details preserved locally. Proceeding...', { id: toastId });
        router.push('/dashboard/kyc/gst');
      } else {
        toast.error('Cloud save failed, but your draft is preserved locally.', { id: toastId });
      }
    } finally {
      setSubmitting(false);
      setSavingDraftOnly(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSaveOrProceed(true);
  };

  const showForm = !existingKyc || existingKyc.status === 'REJECTED' || existingKyc.status === 'CHANGES_REQUESTED';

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
                Step 1 of 4: Provide your rental store details, verified Google Maps physical location, and Aadhaar document.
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
                Your store details, physical address, and documents have been verified. Your vehicle listings are active and discoverable to customers across your service areas.
              </p>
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
                Our trust & safety team has scheduled a live video inspection to certify your store and fleet inventory.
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

        {/* State Banner: SUBMITTED */}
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

        {/* State Banner: CHANGES_REQUESTED */}
        {existingKyc && existingKyc.status === 'CHANGES_REQUESTED' && (
          <div className="bg-amber-50 dark:bg-amber-950/20 border-2 border-amber-300 dark:border-amber-800 rounded-3xl p-6 shadow-sm flex gap-4 items-start animate-in slide-in-from-top-4">
            <AlertCircle className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <Typography variant="h4" className="text-amber-800 dark:text-amber-300 font-bold">
                Changes Requested — Please Update & Resubmit
              </Typography>
              <p className="mt-1 text-sm text-amber-700 dark:text-amber-300 font-sans leading-relaxed">
                Notes: <span className="font-bold">{existingKyc.admin_notes || existingKyc.rejection_reason || 'Please review your store details and resubmit.'}</span>
              </p>
            </div>
          </div>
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

        {/* KYC Filling Form (with noValidate for custom JS validation & smooth error scrolling) */}
        {showForm && (
          <form noValidate onSubmit={handleSubmit} className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-28 sm:pb-0">
            
            {/* Local Draft Backup / Pending Sync Banner */}
            {draftSyncStatus === 'saved_local' && (
              <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-900 dark:text-amber-200 text-xs shadow-sm">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{draftSyncMessage || 'Draft is preserved on this device. Cloud sync pending.'}</span>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleSaveOrProceed(false)}
                  disabled={savingDraftOnly}
                  className="rounded-full text-xs font-semibold shrink-0 border-amber-400/50 hover:bg-amber-100/50"
                >
                  <RefreshCw className={cn("w-3.5 h-3.5 mr-1.5", savingDraftOnly && "animate-spin")} />
                  Retry Cloud Sync
                </Button>
              </div>
            )}

            {/* Store Information */}
            <Card className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <Building2 className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Store Details</Typography>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-name" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Name *</label>
                  <input 
                    id="kyc-store-name" 
                    type="text" 
                    value={storeName} 
                    onChange={(e) => setStoreName(e.target.value)}
                    className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                    placeholder="e.g. Hyderabad Premium Wheels" 
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-phone" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Contact Number *</label>
                  <div className="relative">
                    <Phone className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint" />
                    <input 
                      id="kyc-store-phone" 
                      type="tel" 
                      value={storePhone} 
                      onChange={(e) => setStorePhone(e.target.value)}
                      className="w-full h-11 pl-10 pr-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                      placeholder="e.g. +91 98765 43210" 
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-email" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Email Address *</label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-faint" />
                    <input 
                      id="kyc-store-email" 
                      type="email" 
                      value={storeEmail} 
                      onChange={(e) => setStoreEmail(e.target.value)}
                      className="w-full h-11 pl-10 pr-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                      placeholder="e.g. rentals@hyderabadwheels.com" 
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-store-type" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Rental Type *</label>
                  <select 
                    id="kyc-store-type" 
                    value={storeType} 
                    onChange={(e) => setStoreType(e.target.value)}
                    className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary cursor-pointer"
                  >
                    {STORE_TYPES.map(type => (
                      <option key={type.value} value={type.value}>{type.label}</option>
                    ))}
                  </select>
                </div>
              </div>
            </Card>

            {/* Store Address Card */}
            <Card id="kyc-address-card" className="p-6 md:p-8 space-y-6 shadow-card rounded-3xl">
              <div className="flex items-center gap-3 border-b border-border pb-4">
                <MapPin className="w-5 h-5 text-brand-primary" />
                <Typography variant="h4" className="text-text-primary font-bold">Store Physical Address</Typography>
              </div>

              <VerifiedAddressField
                value={{
                  addressLine: addressLine1,
                  city: city,
                  state: state,
                  postalCode: pincode,
                  formattedAddress: formattedAddress,
                  placeId: placeId,
                  lat: latitude || 0,
                  lng: longitude || 0,
                  locality: locality,
                  mapUrl: mapUrl,
                  source: (addressSource as any) || 'manual',
                  isVerified: isAddressVerified,
                }}
                onChange={handleAddressChange}
                requirePostalCode={true}
                showDetectLocation={true}
                alwaysShowDetect={true}
                showAddressLine2={false}
                showBuildingDetails={false}
                addressLabel="Store Address / Locality *"
                addressPlaceholder="Street name, locality, area, or pincode"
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
                  <textarea 
                    id="kyc-products-desc" 
                    rows={4} 
                    value={productsDescription} 
                    onChange={(e) => setProductsDescription(e.target.value)}
                    className="w-full p-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary resize-none"
                    placeholder="Briefly describe the categories and specifications of your catalog..." 
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="kyc-units-summary" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Total Units Summary *</label>
                  <input 
                    id="kyc-units-summary" 
                    type="text" 
                    value={productsQuantitySummary} 
                    onChange={(e) => setProductsQuantitySummary(e.target.value)}
                    className="w-full h-11 px-4 bg-background border border-border rounded-xl focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition text-sm text-text-primary"
                    placeholder="e.g. Total Vehicles: 12 (Cars: 6, Tempo Travellers: 4, Buses: 2)" 
                  />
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
                  type="button"
                  variant="outline"
                  disabled={submitting || savingDraftOnly}
                  onClick={() => handleSaveOrProceed(false)}
                  className="rounded-full px-6 border-border font-semibold flex items-center gap-2"
                >
                  {savingDraftOnly ? <Loader2 className="w-4 h-4 animate-spin text-brand-primary" /> : <Save className="w-4 h-4 text-text-secondary" />}
                  <span>Save Draft</span>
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
              <div className="sm:hidden fixed bottom-0 left-0 right-0 p-3 pb-safe bg-surface-base/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-border-subtle z-50 flex items-center justify-between gap-2 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
                <Button asChild variant="outline" size="sm" className="rounded-full px-3 min-h-[44px] text-xs font-semibold">
                  <Link href="/owner">Cancel</Link>
                </Button>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={submitting || savingDraftOnly}
                    onClick={() => handleSaveOrProceed(false)}
                    className="rounded-full px-3.5 min-h-[44px] text-xs font-semibold flex items-center gap-1.5"
                  >
                    {savingDraftOnly ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    <span>Draft</span>
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    loading={submitting}
                    className="rounded-full px-4 min-h-[44px] text-xs font-bold bg-brand-primary text-white shadow-md flex items-center gap-1.5"
                  >
                    <span>Next: GST</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </PageContainer>
  );
}
