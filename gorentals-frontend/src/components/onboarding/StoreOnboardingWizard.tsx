// File: src/components/onboarding/StoreOnboardingWizard.tsx
'use client';

import React, { useState, useEffect, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  ShieldCheck,
  Building2,
  FileText,
  CreditCard,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Lock,
  Truck,
  Car,
  Bus,
  Info,
} from 'lucide-react';
import {
  validateStoreOnboardingSubmission,
  StoreEntityType,
  StoreTaxStatus,
  StoreInventoryCategory,
  StoreOnboardingInput,
} from '@/lib/storeOnboardingValidator';

export interface StoreOnboardingWizardProps {
  initialUserId?: string;
  initialData?: Partial<StoreOnboardingInput>;
  adminNotes?: string | null;
  onboardingStatus?: string | null;
  onSuccess?: (storeSlug: string) => void;
}

export function StoreOnboardingWizard({
  initialUserId,
  initialData,
  adminNotes,
  onboardingStatus,
  onSuccess,
}: StoreOnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [isPending, startTransition] = useTransition();
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isComplete, setIsComplete] = useState<boolean>(false);
  const [forceEdit, setForceEdit] = useState<boolean>(false);

  // Form State
  const [formData, setFormData] = useState<StoreOnboardingInput>(() => ({
    storeName: initialData?.storeName || '',
    legalEntityName: initialData?.legalEntityName || '',
    entityType: initialData?.entityType || 'INDIVIDUAL',
    taxStatus: initialData?.taxStatus || 'GST_UNREGISTERED_DECLARED',
    panNumber: initialData?.panNumber || '',
    gstin: initialData?.gstin || '',
    stateCode: initialData?.stateCode || '36',
    city: initialData?.city || 'Hyderabad',
    pincode: initialData?.pincode || '500081',
    inventoryCategory:
      initialData?.inventoryCategory && initialData.inventoryCategory !== 'GENERAL_GEAR_ONLY'
        ? initialData.inventoryCategory
        : 'COMMERCIAL_VEHICLES',
    rentACabOrMotorcycleLicenceNumber: initialData?.rentACabOrMotorcycleLicenceNumber || '',
    rentACabOrMotorcycleLicenceExpiryIso: initialData?.rentACabOrMotorcycleLicenceExpiryIso || '',
    bankAccountHolderName: initialData?.bankAccountHolderName || '',
    bankAccountNumberMasked: initialData?.bankAccountNumberMasked || '',
    bankIfscCode: initialData?.bankIfscCode || '',
    rawAadhaarNumberProvided: false,
    consents: initialData?.consents || {
      d1BusinessIdentity: false,
      d2GstUnregistered: false,
      d3GstRegistered: false,
      d4CommercialVehicleCompliance: false,
      d5PaymentAndTdsAuthorisation: false,
      d6MarketplaceIntermediaryRole: false,
      d7RefundAndDamageRules: false,
      d8DpdpPrivacyNoticeUnbundled: false,
      consentVersion: 'v1.0-2026-10-22',
      consentSha256Hash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    },
  }));

  // Sync formData when async initialData resolves after mount
  useEffect(() => {
    if (!initialData) return;
    setFormData((prev) => ({
      ...prev,
      ...initialData,
      storeName: initialData.storeName || prev.storeName,
      legalEntityName: initialData.legalEntityName || prev.legalEntityName,
      city: initialData.city || prev.city,
      pincode: initialData.pincode || prev.pincode,
    }));
  }, [initialData]);

  const updateField = <K extends keyof StoreOnboardingInput>(
    field: K,
    val: StoreOnboardingInput[K]
  ) => {
    setFormData((prev) => {
      const next = { ...prev, [field]: val };
      // Auto sync bank holder with legal name if empty
      if (field === 'legalEntityName' && (!prev.bankAccountHolderName || prev.bankAccountHolderName === prev.legalEntityName)) {
        next.bankAccountHolderName = String(val);
      }
      return next;
    });
  };

  const updateConsent = (key: keyof typeof formData.consents, val: boolean) => {
    setFormData((prev) => ({
      ...prev,
      consents: {
        ...prev.consents,
        [key]: val,
      },
    }));
  };

  const handleNextStep = () => {
    setValidationErrors([]);
    setSubmitError(null);

    // Validate partial step data
    if (step === 1) {
      const pan = formData.panNumber.trim().toUpperCase();
      const errs: string[] = [];
      if (formData.storeName.trim().length < 3) errs.push('Store name must be at least 3 characters.');
      if (formData.legalEntityName.trim().length < 3) errs.push('Legal entity name must be at least 3 characters.');
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(pan)) {
        errs.push('Please enter a valid 10-character PAN (e.g. ABCPS1234K).');
      } else {
        const fourth = pan.charAt(3);
        if (formData.entityType === 'INDIVIDUAL' && fourth !== 'P') {
          errs.push(`Individual entity requires a personal PAN (4th letter 'P'), found '${fourth}'.`);
        }
        if (formData.entityType === 'COMPANY' && fourth !== 'C') {
          errs.push(`Company entity requires a corporate PAN (4th letter 'C'), found '${fourth}'.`);
        }
      }
      if (errs.length > 0) {
        setValidationErrors(errs);
        return;
      }
      setStep(2);
    } else if (step === 2) {
      const errs: string[] = [];
      if (formData.taxStatus === 'GST_REGULAR_ACTIVE') {
        const gstin = (formData.gstin || '').trim().toUpperCase();
        if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gstin)) {
          errs.push('Please enter a valid 15-character GSTIN.');
        } else {
          if (gstin.substring(0, 2) !== formData.stateCode) {
            errs.push(`GSTIN state code '${gstin.substring(0, 2)}' does not match store state '${formData.stateCode}'.`);
          }
          if (gstin.substring(2, 12) !== formData.panNumber.trim().toUpperCase()) {
            errs.push('GSTIN embedded PAN does not match the store PAN number entered in Step 1.');
          }
        }
      }
      if (formData.inventoryCategory === 'COMMERCIAL_VEHICLES' || formData.inventoryCategory === 'BOTH') {
        if (!formData.rentACabOrMotorcycleLicenceNumber?.trim()) {
          errs.push('Rent-a-Cab or Rent-a-Motor Cycle commercial operator licence number is required for self-drive vehicle stores.');
        }
        if (formData.rentACabOrMotorcycleLicenceExpiryIso) {
          const exp = new Date(formData.rentACabOrMotorcycleLicenceExpiryIso);
          if (exp.getTime() <= Date.now()) {
            errs.push('Commercial operator licence expiry date must be in the future.');
          }
        }
      }
      if (errs.length > 0) {
        setValidationErrors(errs);
        return;
      }
      setStep(3);
    } else if (step === 3) {
      const errs: string[] = [];
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(formData.bankIfscCode.trim().toUpperCase())) {
        errs.push('Please enter a valid 11-character bank IFSC code (e.g. HDFC0001234).');
      }
      if (!formData.bankAccountNumberMasked || formData.bankAccountNumberMasked.length < 4) {
        errs.push('Please enter your account number (or last 4 digits).');
      }
      if (errs.length > 0) {
        setValidationErrors(errs);
        return;
      }
      setStep(4);
    }
  };

  const handleFinalSubmit = () => {
    setValidationErrors([]);
    setSubmitError(null);

    // Run full validator + ensure all explicit DPDP opt-in checkboxes are checked
    const result = validateStoreOnboardingSubmission(formData);
    const missingOptIns: string[] = [];
    if (!formData.consents.d5PaymentAndTdsAuthorisation) missingOptIns.push('CONSENT_D5_REQUIRED');
    if (!formData.consents.d6MarketplaceIntermediaryRole) missingOptIns.push('CONSENT_D6_REQUIRED');
    if (!formData.consents.d7RefundAndDamageRules) missingOptIns.push('CONSENT_D7_REQUIRED');

    if (!result.ok || missingOptIns.length > 0) {
      setValidationErrors([...result.errors, ...missingOptIns]);
      return;
    }

    startTransition(async () => {
      try {
        const response = await fetch('/api/owner/onboarding/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...formData,
            userId: initialUserId,
          }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          const detailMsg = Array.isArray(data.details) ? data.details[0] : undefined;
          throw new Error(detailMsg || data.message || data.error || 'Failed to submit store verification.');
        }

        setIsComplete(true);
        if (onSuccess) {
          const slug = formData.storeName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          onSuccess(slug);
        }
      } catch (err: any) {
        console.error('[StoreOnboardingWizard] Submission error:', err);
        setSubmitError(err.message || 'An unexpected error occurred while saving your store profile.');
      }
    });
  };

  const normalizedStatus = (onboardingStatus || '').toUpperCase().trim();
  const isAlreadyVerifiedOrSubmitted =
    !forceEdit &&
    ['APPROVED', 'VERIFIED', 'SUBMITTED', 'KYC_SUBMITTED', 'VIDEO_CALL_SCHEDULED'].includes(normalizedStatus);

  if (isAlreadyVerifiedOrSubmitted) {
    const isApproved = normalizedStatus === 'APPROVED' || normalizedStatus === 'VERIFIED';
    return (
      <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-6 shadow-2xl">
        <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto text-3xl">
          <CheckCircle2 className="w-10 h-10" />
        </div>
        <div className="space-y-3">
          <span className="inline-block px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-full text-xs font-bold uppercase tracking-widest">
            {isApproved ? 'Store KYC Verified & Active' : 'Verification Under Review'}
          </span>
          <h2 className="text-3xl font-black text-white tracking-tight">
            {formData.storeName ? `${formData.storeName} — ` : ''}
            {isApproved ? 'Verification Complete' : 'Application Submitted'}
          </h2>
          <p className="text-slate-300 text-sm leading-relaxed max-w-lg mx-auto">
            {isApproved
              ? 'Your store identity and compliance records are verified. You can manage your fleet, bookings, and payout settings from your dashboard.'
              : 'Your verification application has been submitted and is currently being reviewed by our compliance team.'}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              router.push('/dashboard');
              router.refresh();
            }}
            className="w-full sm:w-auto px-8 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-full text-xs uppercase tracking-widest transition-all shadow-lg active:scale-95"
          >
            Go to Command Center
          </button>
          <button
            type="button"
            onClick={() => setForceEdit(true)}
            className="w-full sm:w-auto px-6 py-3.5 bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold rounded-full text-xs uppercase tracking-widest transition-all border border-slate-700"
          >
            Update Verification Details
          </button>
        </div>
      </div>
    );
  }

  if (isComplete) {
    return (
      <div className="bg-slate-900 border border-emerald-500/30 rounded-3xl p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-6 shadow-2xl">
        <div className="w-20 h-20 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto text-3xl">
          <CheckCircle2 className="w-10 h-10" />
        </div>
        <div className="space-y-3">
          <span className="inline-block px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-full text-xs font-bold uppercase tracking-widest">
            Phase 1 Onboarding Complete
          </span>
          <h2 className="text-3xl font-black text-white tracking-tight">
            Store Profile Created Successfully!
          </h2>
          <p className="text-slate-300 text-sm leading-relaxed max-w-lg mx-auto">
            Your store is registered in <span className="text-white font-semibold">Founding Partner (Onboarding-Only) Mode</span>.
            Your catalog is ready for inventory upload. Payouts and bookings will activate upon compliance team verification.
          </p>
        </div>

        <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-4 text-left space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-400">
            <Lock className="w-4 h-4 text-amber-400" />
            <span>4-Gate Marketplace Safety Status:</span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2 bg-slate-900 rounded-lg border border-slate-800">
              <span className="text-slate-400 block">Gate 1 (Store Identity):</span>
              <span className="text-amber-400 font-bold">KYC_SUBMITTED</span>
            </div>
            <div className="p-2 bg-slate-900 rounded-lg border border-slate-800">
              <span className="text-slate-400 block">Gate 4 (Payment Status):</span>
              <span className="text-slate-300 font-bold">PAYMENT_DISABLED (Locked)</span>
            </div>
          </div>
        </div>

        <button
          onClick={() => {
            router.push('/dashboard/listings');
            router.refresh();
          }}
          className="w-full sm:w-auto px-8 py-3.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-full text-xs uppercase tracking-widest transition-all shadow-lg active:scale-95"
        >
          Add Your First Listing
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-10 shadow-2xl space-y-8">
      {/* Changes Requested Banner */}
      {(onboardingStatus === 'CHANGES_REQUESTED' || adminNotes) && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-400">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
            <div>
              <h4 className="font-bold text-sm text-white">Compliance Action Required: Changes Requested</h4>
              <p className="text-xs mt-1 text-slate-300">
                {adminNotes || 'Our compliance reviewer requested updates to your onboarding details. Please review your information below, make the necessary corrections, and re-submit your application.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Wizard Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div>
          <span className="text-xs font-bold uppercase tracking-widest text-indigo-400">
            Store Owner Onboarding
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight mt-1">
            Real-Data Verification Wizard
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Compliant with Indian IT Act, GSTN, and Digital Personal Data Protection Act, 2023.
          </p>
        </div>
        <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800 border border-slate-700 text-xs font-bold text-slate-300 self-start sm:self-auto">
          <span>Step {step} of 4</span>
        </div>
      </div>

      {/* Step Progress Indicators */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { num: 1, label: 'Identity & PAN', icon: Building2 },
          { num: 2, label: 'Tax & Category', icon: FileText },
          { num: 3, label: 'Settlement Bank', icon: CreditCard },
          { num: 4, label: 'DPDP Consents', icon: ShieldCheck },
        ].map((s) => {
          const Icon = s.icon;
          const isActive = step === s.num;
          const isDone = step > s.num;
          return (
            <div
              key={s.num}
              className={`p-3 rounded-2xl border text-center transition-all ${
                isActive
                  ? 'bg-indigo-600/10 border-indigo-500/50 text-indigo-400'
                  : isDone
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-slate-950/40 border-slate-800 text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5 mx-auto mb-1" />
              <span className="block text-[11px] font-bold leading-tight">{s.label}</span>
            </div>
          );
        })}
      </div>

      {/* Error Banners */}
      {validationErrors.length > 0 && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-red-300 space-y-1.5 text-xs">
          <div className="flex items-center gap-2 font-bold text-red-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Please correct the following before continuing:</span>
          </div>
          <ul className="list-disc list-inside space-y-1 pl-1">
            {validationErrors.map((e, idx) => (
              <li key={idx}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      {submitError && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-2xl p-4 text-red-300 text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-400" />
          <span>{submitError}</span>
        </div>
      )}

      {/* STEP 1: Business Identity & Entity Type */}
      {step === 1 && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Store Public Name *
              </label>
              <input
                type="text"
                value={formData.storeName}
                onChange={(e) => updateField('storeName', e.target.value)}
                placeholder="e.g. Hyderabad Tourist Fleet Services"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
              <span className="text-[11px] text-slate-500">Public store name displayed on listings.</span>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Legal Entity Name *
              </label>
              <input
                type="text"
                value={formData.legalEntityName}
                onChange={(e) => updateField('legalEntityName', e.target.value)}
                placeholder="e.g. Ravi Kumar or Apex Media Pvt Ltd"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
              <span className="text-[11px] text-slate-500">Must match government PAN card and bank account.</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Entity Legal Type *
              </label>
              <select
                value={formData.entityType}
                onChange={(e) => updateField('entityType', e.target.value as StoreEntityType)}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              >
                <option value="INDIVIDUAL">Individual / Proprietorship (PAN 4th letter 'P')</option>
                <option value="COMPANY">Private Limited / Limited Company (PAN 4th letter 'C')</option>
                <option value="PARTNERSHIP">Partnership Firm (PAN 4th letter 'F')</option>
                <option value="LLP">Limited Liability Partnership (LLP)</option>
                <option value="HUF">Hindu Undivided Family (HUF)</option>
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Permanent Account Number (PAN) *
              </label>
              <input
                type="text"
                maxLength={10}
                value={formData.panNumber}
                onChange={(e) => updateField('panNumber', e.target.value.toUpperCase())}
                placeholder="e.g. ABCPS1234K"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white uppercase font-mono focus:outline-none focus:border-indigo-500"
              />
              <span className="text-[11px] text-slate-500">
                4th character denotes entity: P = Individual, C = Company.
              </span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400">State Code</label>
              <input
                type="text"
                value={formData.stateCode}
                onChange={(e) => updateField('stateCode', e.target.value)}
                placeholder="36"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white text-center font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400">City</label>
              <input
                type="text"
                value={formData.city}
                onChange={(e) => updateField('city', e.target.value)}
                placeholder="Hyderabad"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-slate-400">Pincode</label>
              <input
                type="text"
                maxLength={6}
                value={formData.pincode}
                onChange={(e) => updateField('pincode', e.target.value)}
                placeholder="500081"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-xs text-white font-mono"
              />
            </div>
          </div>
        </div>
      )}

      {/* STEP 2: Category & Tax Regime */}
      {step === 2 && (
        <div className="space-y-6">
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Primary Rental Inventory Category *
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: 'COMMERCIAL_VEHICLES' as StoreInventoryCategory,
                  label: 'Cars & Motorbikes',
                  desc: 'Self-drive and chauffeur-driven cars & bikes',
                  icon: Car,
                },
                {
                  id: 'BOTH' as StoreInventoryCategory,
                  label: 'Full Commercial Fleet',
                  desc: 'Cars, bikes, vans, tempo travellers, mini buses & coaches',
                  icon: Bus,
                },
              ].map((cat) => {
                const Icon = cat.icon;
                const isSel = formData.inventoryCategory === cat.id;
                return (
                  <button
                    type="button"
                    key={cat.id}
                    onClick={() => updateField('inventoryCategory', cat.id)}
                    className={`p-4 rounded-2xl border text-left transition-all ${
                      isSel
                        ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-md'
                        : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                    }`}
                  >
                    <Icon className="w-5 h-5 mb-2 text-indigo-400" />
                    <div className="font-bold text-xs text-white">{cat.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{cat.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
              GST Tax Regime *
            </label>
            <select
              value={formData.taxStatus}
              onChange={(e) => updateField('taxStatus', e.target.value as StoreTaxStatus)}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-indigo-500"
            >
              <option value="GST_UNREGISTERED_DECLARED">
                Unregistered Store (Turnover under ₹20L/₹40L statutory threshold)
              </option>
              <option value="GST_REGULAR_ACTIVE">
                GST Registered Business (Regular 15-char GSTIN)
              </option>
              <option value="GST_COMPOSITION_ACTIVE">
                GST Composition Scheme
              </option>
            </select>
          </div>

          {formData.taxStatus === 'GST_REGULAR_ACTIVE' && (
            <div className="space-y-2 p-4 bg-slate-950/60 border border-slate-800 rounded-2xl">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                15-Digit GSTIN Number *
              </label>
              <input
                type="text"
                maxLength={15}
                value={formData.gstin || ''}
                onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
                placeholder="e.g. 36AABCD1234F1Z5"
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white uppercase font-mono focus:outline-none focus:border-indigo-500"
              />
              <span className="text-[11px] text-slate-400 block">
                Must start with state code ({formData.stateCode}) and embed your PAN ({formData.panNumber || 'PAN'}).
              </span>
            </div>
          )}

          {(formData.inventoryCategory === 'COMMERCIAL_VEHICLES' || formData.inventoryCategory === 'BOTH') && (
            <div className="space-y-4 p-5 bg-indigo-950/20 border border-indigo-500/30 rounded-2xl">
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-400">
                <Truck className="w-4 h-4" />
                <span>Statutory Commercial Self-Drive Licence Details</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300">
                    Rent-a-Cab / Motorcycle Permit No *
                  </label>
                  <input
                    type="text"
                    value={formData.rentACabOrMotorcycleLicenceNumber || ''}
                    onChange={(e) => updateField('rentACabOrMotorcycleLicenceNumber', e.target.value)}
                    placeholder="TS-HYD-RAC-2026-..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-300">Permit Expiry Date *</label>
                  <input
                    type="date"
                    value={formData.rentACabOrMotorcycleLicenceExpiryIso ? formData.rentACabOrMotorcycleLicenceExpiryIso.split('T')[0] : ''}
                    onChange={(e) => updateField('rentACabOrMotorcycleLicenceExpiryIso', e.target.value ? `${e.target.value}T23:59:59Z` : '')}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 3: Bank Settlement Details */}
      {step === 3 && (
        <div className="space-y-6">
          <div className="p-4 bg-slate-950/80 border border-slate-800 rounded-2xl space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Direct Payout Routing Escrow Vault</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Your bank account is vaulted for automated UPI/NEFT disbursements. Bank account holder name must match your Legal Entity Name: <span className="text-white font-semibold">{formData.legalEntityName}</span>.
            </p>
          </div>

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Bank Account Holder Name *
              </label>
              <input
                type="text"
                value={formData.bankAccountHolderName}
                onChange={(e) => updateField('bankAccountHolderName', e.target.value)}
                placeholder="Matches legal entity name"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Bank Account Number (or Masked) *
                </label>
                <input
                  type="text"
                  value={formData.bankAccountNumberMasked}
                  onChange={(e) => updateField('bankAccountNumberMasked', e.target.value)}
                  placeholder="••••••••1234"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Bank IFSC Code *
                </label>
                <input
                  type="text"
                  maxLength={11}
                  value={formData.bankIfscCode}
                  onChange={(e) => updateField('bankIfscCode', e.target.value.toUpperCase())}
                  placeholder="e.g. HDFC0001234"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white uppercase font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: DPDP Act 2023 Consents & Agreement */}
      {step === 4 && (
        <div className="space-y-5">
          <div className="p-4 bg-indigo-950/20 border border-indigo-500/30 rounded-2xl flex items-start gap-3">
            <Info className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-300 leading-relaxed">
              Under India's <span className="text-white font-semibold">Digital Personal Data Protection Act, 2023 (DPDP Act)</span>, consents must be unbundled, explicit, and revocable. We never store raw Aadhaar numbers.
            </div>
          </div>

          <div className="space-y-3">
            {[
              {
                id: 'd1BusinessIdentity' as const,
                title: 'D1: Business Identity & Legal Authority',
                desc: 'I declare that all business names, PAN, and identity details provided belong to my authorized entity.',
              },
              ...(formData.taxStatus === 'GST_REGULAR_ACTIVE' || formData.taxStatus === 'GST_COMPOSITION_ACTIVE'
                ? [
                    {
                      id: 'd3GstRegistered' as const,
                      title: 'D3: GST Registration & Tax Invoice Compliance',
                      desc: 'I confirm my GSTIN is active and authorize GoRentls to reflect GST details on booking tax records.',
                    },
                  ]
                : [
                    {
                      id: 'd2GstUnregistered' as const,
                      title: 'D2: Unregistered GST Threshold Declaration',
                      desc: 'I declare that my aggregate annual turnover does not require mandatory GST registration.',
                    },
                  ]),
              {
                id: 'd4CommercialVehicleCompliance' as const,
                title: 'D4: Commercial Vehicle Permit & Licence Compliance',
                desc: 'I confirm all listed fleet vehicles hold valid commercial insurance, fitness, PUC, and Rent-a-Cab/Motorcycle permits.',
              },
              {
                id: 'd5PaymentAndTdsAuthorisation' as const,
                title: 'D5: Payout Routing & Statutory Tax Withholding',
                desc: 'I authorize GoRentls to route automated escrow disbursements and withhold statutory TDS/TCS where applicable.',
              },
              {
                id: 'd6MarketplaceIntermediaryRole' as const,
                title: 'D6: Marketplace Intermediary Recognition',
                desc: 'I acknowledge that GoRentls operates as an intermediary marketplace platform under Section 79 of the IT Act, 2000.',
              },
              {
                id: 'd7RefundAndDamageRules' as const,
                title: 'D7: Cancellation & Security Deposit Dispute Rules',
                desc: 'I agree to abide by GoRentls automated cancellation refund tiers (48h/24h) and 7-day damage arbitration rules.',
              },
              {
                id: 'd8DpdpPrivacyNoticeUnbundled' as const,
                title: 'D8: DPDP Act 2023 Privacy Notice & Document Security',
                desc: 'I consent to the encrypted verification of uploaded KYC documents stored in private buckets without raw Aadhaar storage.',
              },
            ].map((c) => (
              <label
                key={c.id}
                className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-800 bg-slate-950/50 hover:bg-slate-950 cursor-pointer text-xs"
              >
                <input
                  type="checkbox"
                  checked={formData.consents[c.id]}
                  onChange={(e) => updateConsent(c.id, e.target.checked)}
                  className="mt-0.5 rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-0"
                />
                <div>
                  <div className="font-bold text-white">{c.title}</div>
                  <div className="text-slate-400 text-[11px] mt-0.5">{c.desc}</div>
                </div>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* Wizard Footer Controls */}
      <div className="flex items-center justify-between border-t border-slate-800 pt-6">
        {step > 1 ? (
          <button
            type="button"
            onClick={() => setStep((s) => (s - 1) as any)}
            className="px-5 py-2.5 rounded-xl border border-slate-700 text-slate-300 font-bold text-xs uppercase tracking-wider hover:bg-slate-800 flex items-center gap-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Previous</span>
          </button>
        ) : (
          <div />
        )}

        {step < 4 ? (
          <button
            type="button"
            onClick={handleNextStep}
            className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-bold rounded-xl text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg active:scale-95"
          >
            <span>Continue</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            disabled={isPending}
            onClick={handleFinalSubmit}
            className="px-8 py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg active:scale-95"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{isPending ? 'Verifying & Saving...' : 'Submit Store Verification'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
