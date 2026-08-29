// src/app/(dashboard)/owner/onboarding/kyc/page.tsx
'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-hot-toast';
import { 
  Building2, User, Phone, MapPin, 
  Sparkles, KeyRound, FileUp, Loader2, 
  CheckCircle2, ArrowLeft, ShieldAlert,
  AlertCircle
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

export default function OwnerKYCOnboardingPage() {
  const { user, isLoading: authLoading } = useAuth();
  const router = useRouter();

  const [loading, setLoading] = useState(false);
  const [checkingExisting, setCheckingExisting] = useState(true);
  const [success, setSuccess] = useState(false);

  // Form Fields
  const [legalName, setLegalName] = useState('');
  const [panNumber, setPanNumber] = useState('');
  const [aadhaarLast4, setAadhaarLast4] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');

  // Address fields
  const [addressData, setAddressData] = useState<Partial<VerifiedAddress>>({});

  useEffect(() => {
    if (!authLoading && !user) {
      router.push('/login?from=/owner/onboarding/kyc');
      return;
    }

    const checkKycStatus = async () => {
      if (!user) return;
      try {
        const { data, error } = await supabase
          .from('user_profiles')
          .select('kyc_status, pan_number, gst_number, aadhaar_last4')
          .eq('user_id', user.id)
          .maybeSingle();

        if (!error && data) {
          if (data.kyc_status === 'APPROVED') {
            toast.success('Your KYC is already approved!');
            router.push('/owner');
            return;
          }
          if (data.kyc_status === 'PENDING_REVIEW' || data.kyc_status === 'SUBMITTED') {
            setSuccess(true);
          }
          setLegalName(user.fullName || '');
          setPanNumber(data.pan_number || '');
          setGstNumber(data.gst_number || '');
          setAadhaarLast4(data.aadhaar_last4 || '');
        }
      } catch (err) {
        console.error('Error checking existing KYC:', err);
      } finally {
        setCheckingExisting(false);
      }
    };

    checkKycStatus();
  }, [user, authLoading, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    // Validations
    if (!legalName.trim()) return toast.error('Legal Name is required');
    
    // PAN regex: 5 letters, 4 digits, 1 letter
    const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/i;
    if (!panRegex.test(panNumber)) {
      return toast.error('Invalid PAN Number format (Expected: AAAAA0000A)');
    }

    // Aadhaar regex: exactly 4 digits
    const aadhaarRegex = /^[0-9]{4}$/;
    if (!aadhaarRegex.test(aadhaarLast4)) {
      return toast.error('Aadhaar digits must be exactly 4 numeric digits');
    }

    // GST validation (optional)
    if (gstNumber.trim()) {
      const gstRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/i;
      if (!gstRegex.test(gstNumber)) {
        return toast.error('Invalid GST format (Expected standard 15-digit GSTIN)');
      }
    }

    // Bank account validation
    const bankRegex = /^[0-9]{9,18}$/;
    if (!bankRegex.test(accountNumber)) {
      return toast.error('Bank Account must be numeric and between 9 to 18 digits');
    }

    if (accountNumber !== confirmAccountNumber) {
      return toast.error('Bank Account numbers do not match');
    }

    // IFSC validation: 4 letters, 0, 6 alpha/numeric
    const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/i;
    if (!ifscRegex.test(ifscCode)) {
      return toast.error('Invalid IFSC Code format (Expected: ABCD0123456)');
    }

    // Address validation — owners must provide a verified Google Maps address
    const addrValidation = validateVerifiedAddress(addressData, {
      requirePostalCode: true,
      requireVerification: true,
      allowManualFallback: false,
    });
    if (!addrValidation.isValid) {
      return toast.error(addrValidation.error || 'Store physical address must be verified via Google Maps (📍 Detect My Location or search)');
    }

    setLoading(true);
    const toastId = toast.loading('Submitting KYC details and linking bank account...');

    try {
      // 1. Write details to user_profiles
      const { error: profileErr } = await supabase
        .from('user_profiles')
        .update({
          pan_number: panNumber.toUpperCase(),
          gst_number: gstNumber.toUpperCase() || null,
          aadhaar_last4: aadhaarLast4,
          address: addressData.addressLine || null,
          city: addressData.city || null,
          state: addressData.state || null,
          pincode: addressData.postalCode || null,
          formatted_address: addressData.formattedAddress || null,
          place_id: addressData.placeId || null,
          latitude: addressData.lat || null,
          longitude: addressData.lng || null,
          locality: addressData.locality || null,
          landmark: addressData.landmark || null,
          address_source: addressData.source || 'manual',
          is_address_verified: addressData.isVerified || false,
          address_verified_at: addressData.isVerified ? new Date().toISOString() : null,
          kyc_status: 'PENDING_REVIEW',
          updated_at: new Date().toISOString()
        })
        .eq('user_id', user.id);

      if (profileErr) throw profileErr;

      // 2. Insert/Upsert bank details in owner_payout_accounts
      const { error: payoutErr } = await supabase
        .from('owner_payout_accounts')
        .upsert({
          owner_id: user.id,
          account_type: 'BANK',
          account_number: accountNumber,
          ifsc: ifscCode.toUpperCase(),
          status: 'PENDING',
          updated_at: new Date().toISOString()
        }, { onConflict: 'owner_id' });

      if (payoutErr) throw payoutErr;

      toast.success('KYC and Bank details submitted successfully!', { id: toastId });
      setSuccess(true);
    } catch (err: any) {
      console.error('Error submitting KYC onboarding:', err);
      toast.error(err.message || 'Submission failed. Please try again.', { id: toastId });
    } finally {
      setLoading(false);
    }
  };

  if (authLoading || checkingExisting) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] gap-4 text-[#94a3b8]">
        <Loader2 className="w-8 h-8 animate-spin text-[#4f46e5]" />
        <p className="text-sm font-medium">Checking onboarding status...</p>
      </div>
    );
  }

  if (success) {
    return (
      <PageContainer>
        <div className="flex min-h-[60vh] flex-col items-center justify-center p-6 text-center">
          <div className="max-w-md rounded-2xl border border-emerald-900/50 bg-emerald-950/10 p-8 backdrop-blur-sm">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500 mb-4" />
            <h2 className="text-xl font-bold text-white mb-2">Onboarding Documents Under Review</h2>
            <p className="text-sm text-gray-400 mb-6">
              Thank you! Your KYC details and payout account linkage have been submitted successfully. Our team is currently reviewing your application. We will notify you once approved.
            </p>
            <Button
              onClick={() => router.push('/owner')}
              className="w-full bg-[#4f46e5] hover:bg-[#4338ca] text-white py-3 rounded-lg"
            >
              Back to Owner Dashboard
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="max-w-3xl mx-auto space-y-6">
        
        {/* Header */}
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push('/owner')}
            className="p-2 rounded-lg bg-gray-900 hover:bg-gray-800 border border-gray-850 transition"
          >
            <ArrowLeft className="h-5 w-5 text-gray-400" />
          </button>
          <div>
            <h1 className="text-2xl font-bold text-white">Owner Onboarding & Payout Setup</h1>
            <p className="text-sm text-gray-400">Complete your identity verification to start listing and receiving payouts.</p>
          </div>
        </div>

        {/* Form Card */}
        <Card className="p-6 bg-[#0f1115] border border-gray-850 rounded-2xl shadow-xl">
          <form onSubmit={handleSubmit} className="space-y-6">
            
            {/* Personal details */}
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white border-b border-gray-800 pb-2 flex items-center gap-2">
                <User className="h-5 w-5 text-[#4f46e5]" />
                1. Identity Verification (KYC)
              </h2>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">Legal Name (As on PAN/Aadhaar)</label>
                  <input
                    type="text"
                    required
                    value={legalName}
                    onChange={e => setLegalName(e.target.value)}
                    placeholder="Enter your full legal name"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">PAN Number</label>
                  <input
                    type="text"
                    required
                    maxLength={10}
                    value={panNumber}
                    onChange={e => setPanNumber(e.target.value)}
                    placeholder="AAAAA0000A"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm uppercase"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">Aadhaar Last 4 Digits</label>
                  <input
                    type="text"
                    required
                    maxLength={4}
                    value={aadhaarLast4}
                    onChange={e => setAadhaarLast4(e.target.value.replace(/\D/g, ''))}
                    placeholder="1234"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">GSTIN Number (Optional)</label>
                  <input
                    type="text"
                    maxLength={15}
                    value={gstNumber}
                    onChange={e => setGstNumber(e.target.value)}
                    placeholder="22AAAAA0000A1Z5"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm uppercase"
                  />
                </div>
              </div>
            </div>

            {/* Bank details */}
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white border-b border-gray-800 pb-2 flex items-center gap-2">
                <Building2 className="h-5 w-5 text-[#4f46e5]" />
                2. Bank Account Details (For RazorpayX Payouts)
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">Bank Account Number</label>
                  <input
                    type="password"
                    required
                    value={accountNumber}
                    onChange={e => setAccountNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter your bank account number"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">Confirm Bank Account Number</label>
                  <input
                    type="text"
                    required
                    value={confirmAccountNumber}
                    onChange={e => setConfirmAccountNumber(e.target.value.replace(/\D/g, ''))}
                    placeholder="Re-enter your bank account number to confirm"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-semibold text-gray-400 mb-1.5 uppercase tracking-wide">IFSC Code</label>
                  <input
                    type="text"
                    required
                    maxLength={11}
                    value={ifscCode}
                    onChange={e => setIfscCode(e.target.value)}
                    placeholder="ABCD0123456"
                    className="w-full px-4 py-2.5 bg-gray-950 border border-gray-800 rounded-lg text-white placeholder-gray-600 focus:outline-none focus:border-[#4f46e5] text-sm uppercase"
                  />
                </div>
              </div>
            </div>

            {/* Store Address Section */}
            <div className="space-y-4">
              <h2 className="text-lg font-semibold text-white border-b border-gray-800 pb-2 flex items-center gap-2">
                <MapPin className="h-5 w-5 text-[#4f46e5]" />
                3. Store Physical Location (Google Maps)
              </h2>

              <VerifiedAddressField
                value={addressData}
                onChange={setAddressData}
                requirePostalCode={true}
                showDetectLocation={true}
                alwaysShowDetect={true}
                liveSuggestions={true}
                livePinDrag={true}
                addressLabel="Store Physical Address *"
                addressPlaceholder="Search store address, locality, or landmark..."
              />
            </div>

            {/* Warning Alert */}
            <div className="rounded-lg border border-amber-950 bg-amber-950/20 p-4 flex gap-3">
              <AlertCircle className="h-5 w-5 text-amber-500 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-white">Important Financial Disclaimer</h3>
                <p className="text-xs text-gray-400 mt-1">
                  Ensure all details entered match your bank account passbook exactly. Incorrect bank account numbers or IFSC codes will result in failed payouts or transfers to incorrect accounts, which cannot be reversed.
                </p>
              </div>
            </div>

            {/* Submit */}
            <Button
              type="submit"
              disabled={loading}
              className="w-full bg-[#4f46e5] hover:bg-[#4338ca] text-white py-3 rounded-lg flex items-center justify-center gap-2 font-semibold"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Submitting Application...
                </>
              ) : (
                'Submit Onboarding Documents'
              )}
            </Button>

          </form>
        </Card>

      </div>
    </PageContainer>
  );
}
