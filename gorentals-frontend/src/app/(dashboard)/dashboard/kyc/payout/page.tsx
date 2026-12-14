// src/app/(dashboard)/dashboard/kyc/payout/page.tsx
'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import {
  Wallet,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  HelpCircle,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { KYCStepper } from '@/components/kyc/KYCStepper';
import { PageContainer } from '@/components/layout/PageContainer';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { DECLARATIONS } from '@/lib/kyc/declarations';
import { validateUpiId, validatePayoutStep } from '@/lib/kyc/validation';
import type { PayoutStepData } from '@/lib/kyc/types';

export default function KycPayoutStepPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Form State
  const [primaryUpiId, setPrimaryUpiId] = useState('');
  const [backupUpiId, setBackupUpiId] = useState('');
  const [declarationAccepted, setDeclarationAccepted] = useState(false);
  const [holderName, setHolderName] = useState<string | null>(null);

  // Validation States
  const [upiError, setUpiError] = useState<string | null>(null);
  const [backupUpiError, setBackupUpiError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const primaryInputRef = useRef<HTMLInputElement>(null);

  // 1. Load Draft on mount
  useEffect(() => {
    async function loadDraft() {
      try {
        setLoading(true);
        let loaded = false;
        const res = await fetch('/api/owner/kyc/draft', { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          if (json.success && json.draft?.stepData?.payout) {
            const saved: Partial<PayoutStepData> = json.draft.stepData.payout;
            if (saved.primaryUpiId) setPrimaryUpiId(saved.primaryUpiId);
            if (saved.backupUpiId) setBackupUpiId(saved.backupUpiId);
            if (saved.declarationAccepted) setDeclarationAccepted(saved.declarationAccepted);
            if (saved.holderName) setHolderName(saved.holderName);
            loaded = true;
          }
        }

        if (!loaded && typeof window !== 'undefined') {
          const local = localStorage.getItem('gorentls_kyc_payout_draft_backup');
          if (local) {
            try {
              const saved: Partial<PayoutStepData> = JSON.parse(local);
              if (saved.primaryUpiId) setPrimaryUpiId(saved.primaryUpiId);
              if (saved.backupUpiId) setBackupUpiId(saved.backupUpiId);
              if (saved.declarationAccepted) setDeclarationAccepted(saved.declarationAccepted);
              if (saved.holderName) setHolderName(saved.holderName);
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

  // 2. Primary UPI Change & Validation
  const handlePrimaryUpiChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.trim().toLowerCase();
    setPrimaryUpiId(val);

    if (val.length > 0 && !validateUpiId(val)) {
      setUpiError('Enter a valid UPI ID (e.g., username@okhdfcbank or 9876543210@paytm)');
    } else {
      setUpiError(null);
      // TODO: Hook for live bank penny-drop / NPCI VPA verification when API keys are configured
      // e.g. verifyVpaOnline(val);
    }
  };

  // 3. Backup UPI Change & Validation
  const handleBackupUpiChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.trim().toLowerCase();
    setBackupUpiId(val);

    if (val.length > 0 && !validateUpiId(val)) {
      setBackupUpiError('Invalid backup UPI ID format.');
    } else {
      setBackupUpiError(null);
    }
  };

  // 4. Save and Proceed
  const handleNext = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const stepPayload: PayoutStepData = {
      primaryUpiId: primaryUpiId.trim().toLowerCase(),
      backupUpiId: backupUpiId.trim() ? backupUpiId.trim().toLowerCase() : null,
      declarationAccepted,
      holderName,
    };

    const validation = validatePayoutStep(stepPayload);
    if (!validation.valid) {
      setFormError(validation.error || 'Please provide a valid UPI ID.');
      toast.error(validation.error || 'Please provide a valid UPI ID.');
      primaryInputRef.current?.focus();
      return;
    }

    try {
      setSaving(true);
      // 1. Local backup first
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem('gorentls_kyc_payout_draft_backup', JSON.stringify(stepPayload));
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

      // Reconcile with local backups for Store and GST if cloud draft is missing them
      if (typeof window !== 'undefined') {
        if (!existingData.store) {
          const localStore = localStorage.getItem('gorentls_kyc_store_draft_backup');
          if (localStore) {
            try { existingData.store = JSON.parse(localStore); } catch {}
          }
        }
        if (!existingData.gst) {
          const localGst = localStorage.getItem('gorentls_kyc_gst_draft_backup');
          if (localGst) {
            try { existingData.gst = JSON.parse(localGst); } catch {}
          }
        }
      }

      const updatedDraft = {
        ...existingData,
        payout: stepPayload,
      };

      // 3. Persist to server
      const saveRes = await fetch('/api/owner/kyc/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStep: 2,
          stepData: updatedDraft,
        }),
      });

      if (!saveRes.ok) {
        const errJson = await saveRes.json().catch(() => ({}));
        const msg =
          errJson?.message ||
          errJson?.error ||
          'Could not save payout details to the server. Your input is preserved locally — please retry.';
        setFormError(msg);
        toast.error(msg);
        return;
      }

      toast.success('Payout details saved.');
      router.push('/dashboard/kyc/review');
    } catch {
      const msg =
        'Network error while saving payout details. Your input is preserved locally — please retry.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const isNextDisabled =
    saving ||
    !primaryUpiId ||
    !!upiError ||
    (!!backupUpiId && !!backupUpiError) ||
    !declarationAccepted;

  if (loading) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-sm text-text-secondary">Loading payout settlement details...</p>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="max-w-4xl mx-auto pb-24 sm:pb-12">
        {/* Stepper Navigation */}
        <KYCStepper currentStep={2} maxCompletedStep={2} />

        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider mb-1">
            <span>Step 3 of 4</span>
            <span>•</span>
            <span>Direct Settlement</span>
          </div>
          <Typography variant="h2" className="text-2xl sm:text-3xl font-black text-text-primary">
            Payout / Settlement (UPI)
          </Typography>
          <p className="text-sm text-text-secondary mt-1">
            Enter your UPI ID for instant, zero-delay rental settlement. We do not require bank account numbers, IFSC codes, or cancelled cheques.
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
          {/* Main UPI Card */}
          <Card className="p-6 sm:p-8 space-y-6">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="primary-upi-input" className="block text-sm font-bold text-text-primary">
                  Primary UPI ID <span className="text-rose-500">*</span>
                </label>
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 border border-emerald-500/20">
                  Required
                </span>
              </div>
              <input
                ref={primaryInputRef}
                id="primary-upi-input"
                type="text"
                value={primaryUpiId}
                onChange={handlePrimaryUpiChange}
                placeholder="e.g. mobile@paytm, name@okhdfcbank, store@icici"
                required
                aria-invalid={!!upiError}
                aria-describedby="primary-upi-helper primary-upi-error"
                className="w-full px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 font-mono text-sm tracking-wide focus:outline-none focus:ring-2 focus:ring-brand-primary"
              />
              <p id="primary-upi-helper" className="text-xs text-text-secondary mt-1.5">
                We send your rental payouts to this UPI ID upon booking handover or return.
              </p>
              {upiError && (
                <p id="primary-upi-error" className="text-xs text-rose-500 font-semibold mt-1">
                  {upiError}
                </p>
              )}
            </div>

            {/* Optional Backup UPI */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="backup-upi-input" className="block text-sm font-semibold text-text-primary">
                  Backup UPI ID
                </label>
                <span className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider">
                  Optional
                </span>
              </div>
              <input
                id="backup-upi-input"
                type="text"
                value={backupUpiId}
                onChange={handleBackupUpiChange}
                placeholder="e.g. alternate@upi"
                aria-invalid={!!backupUpiError}
                aria-describedby="backup-upi-helper"
                className="w-full px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 font-mono text-sm tracking-wide focus:outline-none focus:ring-2 focus:ring-brand-primary"
              />
              <p id="backup-upi-helper" className="text-[11px] text-text-tertiary mt-1">
                Used automatically as a failover settlement address if your primary bank encounters UPI network downtime.
              </p>
              {backupUpiError && (
                <p className="text-xs text-rose-500 font-semibold mt-1">
                  {backupUpiError}
                </p>
              )}
            </div>
          </Card>

          {/* Declaration P1 Card */}
          <Card className="p-6 sm:p-8 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider">
              <ShieldCheck className="w-4 h-4" />
              <span>Settlement Authorization (Declaration P1)</span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm leading-relaxed text-text-secondary italic">
              &ldquo;{DECLARATIONS.P1.text}&rdquo;
            </div>

            <label className="flex items-start gap-3 cursor-pointer pt-2">
              <input
                id="payout-declaration-checkbox"
                type="checkbox"
                checked={declarationAccepted}
                onChange={(e) => setDeclarationAccepted(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded text-brand-primary focus:ring-brand-primary"
              />
              <span className="text-xs sm:text-sm text-text-primary font-medium">
                I confirm that this UPI ID belongs to me or my business, and I authorise GoRentls to disburse rental settlements to it. <span className="text-rose-500">*</span>
              </span>
            </label>
          </Card>

          {/* Desktop Navigation Action Bar */}
          <div className="hidden sm:flex items-center justify-between pt-4">
            <Button asChild variant="outline" className="rounded-full px-6 flex items-center gap-2">
              <Link href="/dashboard/kyc/gst">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back: GST Declaration
              </Link>
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={saving}
              disabled={isNextDisabled}
              className="rounded-full px-8 bg-brand-primary text-white shadow-md font-semibold flex items-center gap-2"
            >
              Next: Review & Submit <ArrowRight className="w-4 h-4 ml-1" />
            </Button>
          </div>

          {/* Sticky Mobile Action Bar */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 z-50 p-3.5 pb-safe bg-surface-base/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-border-subtle flex items-center justify-between gap-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
            <Button asChild variant="outline" size="sm" className="rounded-full px-5 min-h-[44px] text-xs font-semibold">
              <Link href="/dashboard/kyc/gst">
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
              <span>Next: Review & Submit</span>
              <ArrowRight className="w-3.5 h-3.5 ml-0.5 inline" />
            </Button>
          </div>
        </form>
      </div>
    </PageContainer>
  );
}
