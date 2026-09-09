// src/app/(dashboard)/owner/profile/page.tsx — Dedicated Owner Store & Business Profile
'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/hooks/useAuth';
import { authService } from '@/services/auth';
import { supabase } from '@/lib/supabase';
import { Typography } from '@/components/ui/Typography';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Avatar } from '@/components/ui/Avatar';
import { PageContainer } from '@/components/layout/PageContainer';
import { VerifiedAddressField } from '@/components/maps/VerifiedAddressField';
import { validateVerifiedAddress } from '@/lib/addressValidation';
import type { Profile, VerifiedAddress } from '@/types';
import { toast } from 'react-hot-toast';
import { 
  Building2, 
  MapPin, 
  Phone, 
  Mail, 
  User, 
  ShieldCheck, 
  Loader2, 
  CheckCircle2, 
  ArrowLeft,
  Sparkles,
  ExternalLink
} from 'lucide-react';
import Link from 'next/link';

export default function OwnerProfilePage() {
  const router = useRouter();
  const { user, updateUser, isLoading: authLoading } = useAuth();
  
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  // Store profile fields
  const [storeName, setStoreName] = useState('');
  const [storePhone, setStorePhone] = useState('');
  const [storeEmail, setStoreEmail] = useState('');
  const [storeType, setStoreType] = useState('CAR_BIKE_STORE');

  // Address form fields
  const [formData, setFormData] = useState({
    fullName: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    pincode: '',
    formatted_address: '',
    place_id: '',
    latitude: null as number | null,
    longitude: null as number | null,
    locality: '',
    landmark: '',
    address_source: 'manual',
    is_address_verified: false,
    dateOfBirth: '',
  });

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/owner/profile');
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    fetchOwnerProfile();
  }, []);

  const fetchOwnerProfile = async () => {
    try {
      setIsLoading(true);
      const data = await authService.getProfile();
      setProfile(data);
      setFormData({
        fullName: data.fullName || '',
        phone: data.phone || '',
        address: data.address || '',
        city: data.city || '',
        state: data.state || '',
        pincode: data.pincode || '',
        formatted_address: data.formatted_address || '',
        place_id: data.place_id || '',
        latitude: data.latitude ?? null,
        longitude: data.longitude ?? null,
        locality: data.locality || '',
        landmark: data.landmark || '',
        address_source: data.address_source || 'manual',
        is_address_verified: data.is_address_verified === true,
        dateOfBirth: data.dateOfBirth || '',
      });

      // Also try fetching store application if exists
      const { data: storeKyc } = await supabase
        .from('owner_kyc_applications')
        .select('*')
        .eq('user_id', data.id)
        .maybeSingle();

      if (storeKyc) {
        setStoreName(storeKyc.store_name || '');
        setStorePhone(storeKyc.store_phone || data.phone || '');
        setStoreEmail(storeKyc.store_email || data.email || '');
        setStoreType(storeKyc.store_type || 'CAR_BIKE_STORE');
        
        // If store address exists, prioritize store location
        if (storeKyc.store_address_line1 || storeKyc.formatted_address) {
          setFormData(prev => ({
            ...prev,
            address: storeKyc.store_address_line1 || prev.address,
            city: storeKyc.store_city || prev.city,
            state: storeKyc.store_state || prev.state,
            pincode: storeKyc.store_pincode || prev.pincode,
            formatted_address: storeKyc.formatted_address || prev.formatted_address,
            place_id: storeKyc.place_id || prev.place_id,
            latitude: storeKyc.latitude ? Number(storeKyc.latitude) : prev.latitude,
            longitude: storeKyc.longitude ? Number(storeKyc.longitude) : prev.longitude,
            locality: storeKyc.locality || prev.locality,
            landmark: storeKyc.landmark || prev.landmark,
            address_source: storeKyc.address_source || prev.address_source,
            is_address_verified: storeKyc.is_address_verified === true,
          }));
        }
      } else {
        setStoreName(data.fullName ? `${data.fullName.split(' ')[0]}'s Rental Store` : 'My Rental Store');
        setStorePhone(data.phone || '');
        setStoreEmail(data.email || '');
      }
    } catch (err) {
      console.error('Failed to load owner profile:', err);
      toast.error('Failed to load owner profile details');
    } finally {
      setIsLoading(false);
    }
  };

  const handleAddressChange = (addr: VerifiedAddress) => {
    setFormData(prev => ({
      ...prev,
      address: addr.addressLine,
      city: addr.city,
      state: addr.state,
      pincode: addr.postalCode,
      formatted_address: addr.formattedAddress,
      place_id: addr.placeId,
      latitude: addr.lat || null,
      longitude: addr.lng || null,
      locality: addr.locality,
      landmark: addr.landmark || addr.addressLine2 || '',
      address_source: addr.source,
      is_address_verified: addr.isVerified,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Owner store profile always requires a Google Maps verified address
    const validation = validateVerifiedAddress({
      addressLine: formData.address,
      city: formData.city,
      state: formData.state,
      postalCode: formData.pincode,
      lat: formData.latitude || 0,
      lng: formData.longitude || 0,
      isVerified: formData.is_address_verified,
    }, { requirePostalCode: true, requireVerification: true, allowManualFallback: false });

    if (!validation.isValid) {
      toast.error(validation.error || 'Store physical address must be verified via Google Maps before saving.');
      return;
    }

    try {
      setIsSaving(true);

      // 1. Update user profile
      const updated = await authService.updateProfile(formData);
      setProfile(updated);
      if (user) {
        updateUser(updated);
      }

      // 2. Sync to owner_kyc_applications if exists
      if (user) {
        await supabase
          .from('owner_kyc_applications')
          .update({
            store_name: storeName,
            store_phone: storePhone,
            store_email: storeEmail,
            store_address_line1: formData.address,
            store_city: formData.city,
            store_state: formData.state,
            store_pincode: formData.pincode,
            formatted_address: formData.formatted_address,
            place_id: formData.place_id,
            latitude: formData.latitude,
            longitude: formData.longitude,
            locality: formData.locality,
            landmark: formData.landmark,
            is_address_verified: formData.is_address_verified,
            address_verified_at: formData.is_address_verified ? new Date().toISOString() : null,
          })
          .eq('user_id', user.id);
      }

      toast.success('Owner Store Profile & Address updated successfully!');
    } catch (err: any) {
      console.error('Failed to update owner profile:', err);
      toast.error('Failed to save changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  if (authLoading || isLoading) {
    return (
      <PageContainer className="py-12">
        <div className="flex flex-col items-center justify-center min-h-[400px] gap-4">
          <Loader2 className="h-10 w-10 animate-spin text-brand-primary" />
          <p className="text-sm font-semibold text-text-secondary">Loading owner profile & store location...</p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer className="py-8 space-y-8 max-w-5xl">
      {/* Header Banner */}
      <div className="bg-surface-lowest dark:bg-surface-subtle p-6 md:p-8 rounded-3xl border border-border-subtle/50 dark:border-slate-800 shadow-[0_4px_25px_rgba(11,28,48,0.03)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <Link 
              href="/dashboard" 
              aria-label="Back to Owner Dashboard"
              className="p-2.5 rounded-xl bg-surface-subtle hover:bg-surface-hover border border-border-subtle transition min-h-[44px] min-w-[44px] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-primary"
            >
              <ArrowLeft className="w-4 h-4 text-text-secondary" />
            </Link>
            <Typography variant="h2" className="text-text-primary font-manrope font-black tracking-tight leading-tight">
              Owner Store & Profile Settings
            </Typography>
          </div>
          <p className="text-xs text-text-secondary font-medium mt-1.5 ml-11">
            Manage your store's public information, Google Maps pickup location, and owner credentials.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {profile?.isVerified ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" /> Verified Store
            </span>
          ) : (
            <Link
              href="/dashboard/kyc"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brand-primary text-white text-xs font-bold hover:bg-brand-hover transition shadow-sm min-h-[44px] flex items-center"
            >
              Complete Store KYC →
            </Link>
          )}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        {/* 1. Store Identity Details */}
        <Card className="p-6 md:p-8 space-y-6 shadow-sm rounded-3xl border border-border-subtle/50">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <Building2 className="w-5 h-5 text-brand-primary" />
            <Typography variant="h4" className="text-text-primary font-bold">Store & Business Details</Typography>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label htmlFor="storeName" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Public Name *</label>
              <Input
                id="storeName"
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                placeholder="e.g. Hyderabad Premium Wheels"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="storePhone" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Contact Phone *</label>
              <Input
                id="storePhone"
                type="tel"
                required
                value={storePhone}
                onChange={(e) => setStorePhone(e.target.value)}
                placeholder="+91 98765 43210"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="storeEmail" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Public Email *</label>
              <Input
                id="storeEmail"
                type="email"
                required
                value={storeEmail}
                onChange={(e) => setStoreEmail(e.target.value)}
                placeholder="sales@yourstore.com"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="storeType" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Store Category</label>
              <select
                id="storeType"
                value={storeType}
                onChange={(e) => setStoreType(e.target.value)}
                className="w-full h-11 px-4 bg-surface border border-border rounded-xl text-sm text-text-primary focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary outline-none transition"
              >
                <option value="CAR_BIKE_STORE">Car & Bike Rental Store</option>
                <option value="CAMERA_STORE">Camera & Audio Rental Store</option>
                <option value="EVENT_STORE">Parties & Events Store</option>
                <option value="OTHER">General Rental Store</option>
              </select>
            </div>
          </div>
        </Card>

        {/* 2. Store Physical Location (Google Maps & Verified Address Field) */}
        <Card className="p-6 md:p-8 space-y-6 shadow-sm rounded-3xl border border-border-subtle/50">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <MapPin className="w-5 h-5 text-brand-primary" />
            <div>
              <Typography variant="h4" className="text-text-primary font-bold">Store Physical Location</Typography>
              <p className="text-xs text-text-secondary mt-0.5">
                Exact verified physical location where renters pick up gear or visit your store.
              </p>
            </div>
          </div>

          <VerifiedAddressField
            value={{
              addressLine: formData.address,
              city: formData.city,
              state: formData.state,
              postalCode: formData.pincode,
              formattedAddress: formData.formatted_address,
              placeId: formData.place_id,
              lat: formData.latitude || 0,
              lng: formData.longitude || 0,
              locality: formData.locality,
              landmark: formData.landmark,
              source: (formData.address_source as any) || 'manual',
              isVerified: formData.is_address_verified,
            }}
            onChange={handleAddressChange}
            requirePostalCode={true}
            showDetectLocation={true}
            alwaysShowDetect={true}
            liveSuggestions={true}
            livePinDrag={true}
            addressLabel="Store Address / Locality *"
            addressPlaceholder="Search store locality, street, or landmark..."
          />
        </Card>

        {/* 3. Owner Personal Profile Details */}
        <Card className="p-6 md:p-8 space-y-6 shadow-sm rounded-3xl border border-border-subtle/50">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <User className="w-5 h-5 text-brand-primary" />
            <Typography variant="h4" className="text-text-primary font-bold">Owner Legal Representative</Typography>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label htmlFor="fullName" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Full Legal Name</label>
              <Input
                id="fullName"
                type="text"
                value={formData.fullName}
                onChange={(e) => setFormData(prev => ({ ...prev, fullName: e.target.value }))}
                placeholder="Your full name"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="personalPhone" className="text-xs font-bold text-text-secondary uppercase tracking-wider">Personal Phone</label>
              <Input
                id="personalPhone"
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData(prev => ({ ...prev, phone: e.target.value }))}
                placeholder="+91 98765 43210"
                required
              />
            </div>
          </div>
        </Card>

        {/* Save Bar */}
        <div className="flex items-center justify-between pt-2">
          <Link
            href="/dashboard/profile"
            className="text-xs font-bold text-brand-primary hover:underline flex items-center gap-1"
          >
            Switch to Renter Profile View →
          </Link>

          <Button
            type="submit"
            disabled={isSaving}
            className="bg-brand-primary hover:bg-brand-hover text-white rounded-full px-10 h-12 font-bold shadow-md active:scale-95 transition"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                Saving Store Profile...
              </>
            ) : (
              'Save Store Profile & Address'
            )}
          </Button>
        </div>
      </form>
    </PageContainer>
  );
}
