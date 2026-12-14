// src/app/(dashboard)/dashboard/kyc/gst/page.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import {
  Receipt,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Building2,
  FileCheck,
  ShieldCheck,
  HelpCircle,
  Loader2,
} from 'lucide-react';
import { KYCStepper } from '@/components/kyc/KYCStepper';
import { PageContainer } from '@/components/layout/PageContainer';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { DECLARATIONS } from '@/lib/kyc/declarations';
import { validateGstin, validateGstStep } from '@/lib/kyc/validation';
import type { GstStepData, NonCollectionReason } from '@/lib/kyc/types';

export default function KycGstStepPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [verifyingGstin, setVerifyingGstin] = useState(false);

  // Form State
  const [gstStatus, setGstStatus] = useState<'registered' | 'unregistered'>('unregistered');
  const [gstin, setGstin] = useState('');
  const [taxCollection, setTaxCollection] = useState<'collecting' | 'not_collecting' | 'none'>('none');
  const [nonCollectionReason, setNonCollectionReason] = useState<NonCollectionReason>('COMPOSITION_SCHEME');
  const [nonCollectionNote, setNonCollectionNote] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [signedName, setSignedName] = useState('');
  const [verifiedTradeName, setVerifiedTradeName] = useState<string | null>(null);
  const [verifiedState, setVerifiedState] = useState<string | null>(null);

  // Errors
  const [gstinError, setGstinError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const gstinInputRef = useRef<HTMLInputElement>(null);
  const signedNameInputRef = useRef<HTMLInputElement>(null);

  // 1. Load Draft on mount
  useEffect(() => {
    async function loadDraft() {
      try {
        setLoading(true);
        let loaded = false;
        const res = await fetch('/api/owner/kyc/draft', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          if (json.success && json.draft?.stepData?.gst) {
            const saved: Partial<GstStepData> = json.draft.stepData.gst;
            if (saved.gstStatus) setGstStatus(saved.gstStatus);
            if (saved.gstin) setGstin(saved.gstin);
            if (saved.taxCollection) setTaxCollection(saved.taxCollection);
            if (saved.nonCollectionReason) setNonCollectionReason(saved.nonCollectionReason);
            if (saved.nonCollectionNote) setNonCollectionNote(saved.nonCollectionNote);
            if (saved.declarationAccepted) setDeclarationAccepted(saved.declarationAccepted);
            if (saved.signedName) setSignedName(saved.signedName);
            if (saved.verifiedTradeName) setVerifiedTradeName(saved.verifiedTradeName);
            if (saved.verifiedState) setVerifiedState(saved.verifiedState);
            loaded = true;
          }
        }

        if (!loaded && typeof window !== 'undefined') {
          const local = localStorage.getItem('gorentls_kyc_gst_draft_backup');
          if (local) {
            try {
              const saved: Partial<GstStepData> = JSON.parse(local);
              if (saved.gstStatus) setGstStatus(saved.gstStatus);
              if (saved.gstin) setGstin(saved.gstin);
              if (saved.taxCollection) setTaxCollection(saved.taxCollection);
              if (saved.nonCollectionReason) setNonCollectionReason(saved.nonCollectionReason);
              if (saved.nonCollectionNote) setNonCollectionNote(saved.nonCollectionNote);
              if (saved.declarationAccepted) setDeclarationAccepted(saved.declarationAccepted);
              if (saved.signedName) setSignedName(saved.signedName);
              if (saved.verifiedTradeName) setVerifiedTradeName(saved.verifiedTradeName);
              if (saved.verifiedState) setVerifiedState(saved.verifiedState);
            } catch {}
          }
        }
      } catch (e) {
        console.warn('Failed to load draft:', e);
      } finally {
        setLoading(false);
      }
    }
    loadDraft();
  }, []);

  // 2. Switching GST status handler (Switching to unregistered CLEARS any previously entered GSTIN)
  const handleStatusChange = (newStatus: 'registered' | 'unregistered') => {
    setGstStatus(newStatus);
    setDeclarationAccepted(false);
    setFormError(null);

    if (newStatus === 'unregistered') {
      setGstin('');
      setTaxCollection('none');
      setVerifiedTradeName(null);
      setVerifiedState(null);
      setGstinError(null);
    } else {
      setTaxCollection('collecting');
    }
  };

  // 3. GSTIN change & inline validation
  const handleGstinChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15);
    setGstin(val);
    setVerifiedTradeName(null);
    setVerifiedState(null);

    if (val.length === 15) {
      const check = validateGstin(val);
      if (!check.valid) {
        setGstinError(check.error || 'Invalid GSTIN');
      } else {
        setGstinError(null);
        // Optional: trigger verify API if available
        verifyGstinOnline(val);
      }
    } else if (val.length > 0) {
      setGstinError(`Enter 15 alphanumeric characters (${val.length}/15)`);
    } else {
      setGstinError(null);
    }
  };

  const verifyGstinOnline = async (gstinVal: string) => {
    try {
      setVerifyingGstin(true);
      const stateCode = gstinVal.slice(0, 2);
      const res = await fetch('/api/owner/onboarding/verify-gstin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gstin: gstinVal, stateCode }),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.success && data.result) {
          setVerifiedTradeName(data.result.tradeName || data.result.legalBusinessName || null);
          setVerifiedState(data.result.stateCode || null);
        }
      }
    } catch {
      // Non-blocking verification lookup
    } finally {
      setVerifyingGstin(false);
    }
  };

  // 4. Save and Proceed
  const handleNext = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const stepPayload: GstStepData = {
      gstStatus,
      gstin: gstStatus === 'registered' ? gstin.trim().toUpperCase() : null,
      taxCollection: gstStatus === 'registered' ? taxCollection : 'none',
      nonCollectionReason: gstStatus === 'registered' && taxCollection === 'not_collecting' ? nonCollectionReason : null,
      nonCollectionNote: gstStatus === 'registered' && taxCollection === 'not_collecting' ? nonCollectionNote.trim() : null,
      declarationAccepted,
      signedName: signedName.trim(),
      verifiedTradeName,
      verifiedState,
    };

    const validation = validateGstStep(stepPayload);
    if (!validation.valid) {
      setFormError(validation.error || 'Please complete all required fields.');
      toast.error(validation.error || 'Please complete all required fields.');

      // Move focus to first error
      if (!gstin && gstStatus === 'registered') {
        gstinInputRef.current?.focus();
      } else if (!signedName) {
        signedNameInputRef.current?.focus();
      }
      return;
    }

    try {
      setSaving(true);
      // 1. Immediately backup to local storage
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('gorentls_kyc_gst_draft_backup', JSON.stringify(stepPayload));
        } catch {}
      }

      // 2. Fetch existing cloud draft to merge
      let existingData: any = {};
      try {
        const draftRes = await fetch('/api/owner/kyc/draft');
        if (draftRes.ok) {
          const draftJson = await draftRes.json().catch(() => ({}));
          existingData = draftJson?.draft?.stepData || {};
        }
      } catch {}

      // Reconcile with local backups for Store and Payout if cloud draft is missing them
      if (typeof window !== 'undefined') {
        if (!existingData.store) {
          const localStore = localStorage.getItem('gorentls_kyc_store_draft_backup');
          if (localStore) {
            try { existingData.store = JSON.parse(localStore); } catch {}
          }
        }
        if (!existingData.payout) {
          const localPayout = localStorage.getItem('gorentls_kyc_payout_draft_backup');
          if (localPayout) {
            try { existingData.payout = JSON.parse(localPayout); } catch {}
          }
        }
      }

      const updatedDraft = {
        ...existingData,
        gst: stepPayload,
      };

      // 3. Persist to server
      const saveRes = await fetch('/api/owner/kyc/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStep: 1,
          stepData: updatedDraft,
        }),
      });

      if (!saveRes.ok) {
        // Non-blocking fallback: Local draft preserved
        toast.success('GST Declaration preserved on this device. Proceeding to Payout Setup...');
        router.push('/dashboard/kyc/payout');
        return;
      }

      toast.success('GST Declaration saved.');
      router.push('/dashboard/kyc/payout');
    } catch {
      // Non-blocking fallback: Local draft preserved
      toast.success('GST Declaration preserved on this device. Proceeding to Payout Setup...');
      router.push('/dashboard/kyc/payout');
    } finally {
      setSaving(false);
    }
  };

  // Active declaration text
  const activeDeclaration =
    gstStatus === 'unregistered'
      ? DECLARATIONS.U1
      : taxCollection === 'collecting'
      ? DECLARATIONS.R1
      : DECLARATIONS.R2;

  const isNextDisabled =
    saving ||
    !declarationAccepted ||
    !signedName.trim() ||
    (gstStatus === 'registered' && (!gstin || !!gstinError));

  if (loading) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-sm text-text-secondary">Loading GST declaration details...</p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="max-w-4xl mx-auto pb-24 sm:pb-12">
        {/* Stepper Navigation */}
        <KYCStepper currentStep={1} maxCompletedStep={1} />

        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider mb-1">
            <span>Step 2 of 4</span>
            <span>•</span>
            <span>Tax Compliance</span>
          </div>
          <Typography variant="h2" className="text-2xl sm:text-3xl font-black text-text-primary">
            GST Registration & Declaration
          </Typography>
          <p className="text-sm text-text-secondary mt-1">
            Indian tax law requires declaring your Goods & Services Tax (GST) status for rental equipment payouts.
          </p>
        </div>

        {formError && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-6 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-sm text-rose-800 dark:text-rose-300 font-medium">{formError}</div>
          </div>
        )}

        <form onSubmit={handleNext} noValidate className="space-y-6 pb-28 sm:pb-0">
          {/* Card Select: Registered vs. Not Registered */}
          <div role="radiogroup" aria-label="GST Registration Status" className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Card 1: Registered */}
            <label
              htmlFor="status-registered"
              className={`relative flex flex-col p-6 rounded-2xl border-2 cursor-pointer transition-all duration-200 ${
                gstStatus === 'registered'
                  ? 'border-brand-primary bg-brand-50/20 dark:bg-brand-950/20 ring-2 ring-brand-primary/20 shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-slate-900'
              }`}
            >
              <div className="flex items-start justify-between mb-3">
                <input
                  id="status-registered"
                  type="radio"
                  name="gstStatus"
                  value="registered"
                  checked={gstStatus === 'registered'}
                  onChange={() => handleStatusChange('registered')}
                  className="w-4 h-4 text-brand-primary focus:ring-brand-primary mt-1"
                />
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-100 text-brand-primary dark:bg-brand-900/40">
                  Standard Business
                </span>
              </div>
              <span className="font-bold text-base text-text-primary">I am GST registered</span>
              <p className="text-xs text-text-secondary mt-1.5 leading-relaxed font-sans">
                You have a 15-digit GSTIN issued by the Government of India for your rental business.
              </p>
            </label>

            {/* Card 2: Not Registered */}
            <label
              htmlFor="status-unregistered"
              className={`relative flex flex-col p-6 rounded-2xl border-2 cursor-pointer transition-all duration-200 ${
                gstStatus === 'unregistered'
                  ? 'border-brand-primary bg-brand-50/20 dark:bg-brand-950/20 ring-2 ring-brand-primary/20 shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 bg-white dark:bg-slate-900'
              }`}
            >
              <div className="flex items-start justify-between mb-3">
                <input
                  id="status-unregistered"
                  type="radio"
                  name="gstStatus"
                  value="unregistered"
                  checked={gstStatus === 'unregistered'}
                  onChange={() => handleStatusChange('unregistered')}
                  className="w-4 h-4 text-brand-primary focus:ring-brand-primary mt-1"
                />
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                  Turnover &lt; ₹20L
                </span>
              </div>
              <span className="font-bold text-base text-text-primary">I am not GST registered</span>
              <p className="text-xs text-text-secondary mt-1.5 leading-relaxed font-sans">
                Your total annual business turnover is below the statutory threshold (₹20 Lakhs). No GSTIN required.
              </p>
            </label>
          </div>

          {/* PATH A: Registered Fields */}
          {gstStatus === 'registered' && (
            <Card className="p-6 sm:p-8 space-y-6 animate-in fade-in duration-300">
              <div>
                <label htmlFor="gstin-input" className="block text-sm font-bold text-text-primary mb-1">
                  GST Identification Number (GSTIN) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    ref={gstinInputRef}
                    id="gstin-input"
                    type="text"
                    value={gstin}
                    onChange={handleGstinChange}
                    maxLength={15}
                    placeholder="e.g. 36AAACH7409R1ZZ"
                    aria-invalid={!!gstinError}
                    aria-describedby={gstinError ? 'gstin-error' : undefined}
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 font-mono uppercase text-sm tracking-wider focus:outline-none focus:ring-2 focus:ring-brand-primary"
                  />
                  {verifyingGstin && (
                    <div className="absolute right-3 top-3.5 flex items-center gap-1.5 text-xs text-text-secondary">
                      <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
                      <span>Verifying...</span>
                    </div>
                  )}
                </div>
                {gstinError && (
                  <p id="gstin-error" className="text-xs text-rose-500 font-semibold mt-1.5">
                    {gstinError}
                  </p>
                )}
                {verifiedTradeName && (
                  <div className="mt-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20 p-2.5 rounded-lg flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>Verified Trade Name: <strong>{verifiedTradeName}</strong></span>
                  </div>
                )}
              </div>

              {/* Tax Collection Eligibility */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                <span className="block text-sm font-bold text-text-primary mb-2">
                  Are you eligible and willing to collect GST from renters? <span className="text-rose-500">*</span>
                </span>
                <div className="flex gap-6">
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-medium">
                    <input
                      type="radio"
                      name="taxCollection"
                      value="collecting"
                      checked={taxCollection === 'collecting'}
                      onChange={() => setTaxCollection('collecting')}
                      className="text-brand-primary focus:ring-brand-primary"
                    />
                    <span>Yes (Add GST to rentals & issue tax invoices)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm font-medium">
                    <input
                      type="radio"
                      name="taxCollection"
                      value="not_collecting"
                      checked={taxCollection === 'not_collecting'}
                      onChange={() => setTaxCollection('not_collecting')}
                      className="text-brand-primary focus:ring-brand-primary"
                    />
                    <span>No (Exempt or composition scheme)</span>
                  </label>
                </div>
              </div>

              {/* Reason if Not Collecting */}
              {taxCollection === 'not_collecting' && (
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 space-y-4">
                  <div>
                    <label htmlFor="reason-select" className="block text-xs font-bold text-text-primary mb-1">
                      Reason for non-collection <span className="text-rose-500">*</span>
                    </label>
                    <select
                      id="reason-select"
                      value={nonCollectionReason}
                      onChange={(e) => setNonCollectionReason(e.target.value as NonCollectionReason)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                    >
                      <option value="COMPOSITION_SCHEME">Composition Scheme (Section 10)</option>
                      <option value="EXEMPT_SUPPLIES">Exempt Supplies / Goods</option>
                      <option value="OTHER">Other Statutory Exemption</option>
                    </select>
                  </div>

                  {nonCollectionReason === 'OTHER' && (
                    <div>
                      <label htmlFor="reason-note" className="block text-xs font-bold text-text-primary mb-1">
                        Explanation Note <span className="text-rose-500">*</span>
                      </label>
                      <input
                        id="reason-note"
                        type="text"
                        value={nonCollectionNote}
                        onChange={(e) => setNonCollectionNote(e.target.value)}
                        placeholder="Briefly state statutory reason"
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-primary"
                      />
                    </div>
                  )}
                </div>
              )}
            </Card>
          )}

          {/* PATH B: Unregistered Info Callout */}
          {gstStatus === 'unregistered' && (
            <Card className="p-5 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-2xl flex items-start gap-3">
              <HelpCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                <span className="font-bold">Statutory Exemption Notice: </span>
                As an unregistered supplier, you will <strong>not collect GST</strong> from renters, and no GST will be added to your rental listings. If your annual aggregate turnover across all businesses exceeds ₹20 Lakhs (or ₹10 Lakhs in Special Category states), you are legally obligated to register for GST and notify GoRentls immediately.
              </div>
            </Card>
          )}

          {/* Declaration Section (Required on both paths) */}
          <Card className="p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Statutory Declaration ({activeDeclaration.key})</span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm leading-relaxed text-text-secondary font-sans italic">
              &ldquo;{activeDeclaration.text}&rdquo;
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                id="declaration-checkbox"
                type="checkbox"
                checked={declarationAccepted}
                onChange={(e) => setDeclarationAccepted(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded text-brand-primary focus:ring-brand-primary"
              />
              <span className="text-xs sm:text-sm text-text-primary font-medium">
                I have read, agree to, and sign the declaration above under penalties of applicable statutory law. <span className="text-rose-500">*</span>
              </span>
            </label>

            <div>
              <label htmlFor="signed-name-input" className="block text-xs font-bold text-text-primary uppercase tracking-wider mb-1">
                Type your full legal name to sign <span className="text-rose-500">*</span>
              </label>
              <input
                ref={signedNameInputRef}
                id="signed-name-input"
                type="text"
                value={signedName}
                onChange={(e) => setSignedName(e.target.value)}
                placeholder="e.g. Ramesh Kumar"
                required
                className="w-full max-w-md px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary"
              />
              <p className="text-[11px] text-text-tertiary mt-1">
                Must match your PAN card or official government identity record.
              </p>
            </div>
          </Card>

          {/* Desktop Navigation Action Bar */}
          <div className="hidden sm:flex items-center justify-between pt-4">
            <Button asChild variant="outline" className="rounded-full px-6 flex items-center gap-2">
              <Link href="/dashboard/kyc">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back: Store Details
              </Link>
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              disabled={isNextDisabled}
              className="rounded-full px-8 bg-brand-primary text-white shadow-md font-semibold flex items-center gap-2"
            >
              Next: Settlement (UPI) <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </div>

          {/* Sticky Mobile Action Bar */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 z-50 p-3.5 pb-safe bg-surface-base/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-border-subtle flex items-center justify-between gap-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
            <Button asChild variant="outline" size="sm" className="rounded-full px-5 min-h-[44px] text-xs font-semibold">
              <Link href="/dashboard/kyc">
                <ArrowLeft className="w-3.5 h-3.5 mr-1 inline" /> Back
              </Link>
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={saving}
              disabled={isNextDisabled}
              className="rounded-full px-6 min-h-[44px] bg-brand-primary text-white shadow-md font-bold text-xs flex items-center gap-1.5"
            >
              <span>Next: Settlement (UPI)</span>
              <ArrowRight className="w-3.5 h-3.5 ml-0.5 inline" />
            </Button>
          </div>
        </form>
      </div>
    </PageContainer>
  );
}
