// src/app/(dashboard)/dashboard/kyc/review/page.tsx
'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'react-hot-toast';
import {
  FileCheck,
  Building2,
  Receipt,
  Wallet,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Edit2,
  ArrowLeft,
  ArrowRight,
  Loader2,
  Clock,
  Sparkles,
} from 'lucide-react';
import { KYCStepper } from '@/components/kyc/KYCStepper';
import { PageContainer } from '@/components/layout/PageContainer';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Typography } from '@/components/ui/Typography';
import { maskUpiId, validateFullKycSubmission } from '@/lib/kyc/validation';
import type { KycDraftState, KycSubmissionPayload } from '@/lib/kyc/types';
import { supabase } from '@/lib/supabase';

export default function KycReviewStepPage() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);

  // Loaded draft
  const [draft, setDraft] = useState<KycDraftState | null>(null);
  const [finalConsentAccepted, setFinalConsentAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [missingStepMessage, setMissingStepMessage] = useState<{ step: number; label: string; link: string; message: string } | null>(null);

  // 1. Load Draft on mount
  useEffect(() => {
    async function loadDraft() {
      try {
        setLoading(true);
        setError(null);
        setMissingStepMessage(null);

        // Check if application is already submitted or approved
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const { data: existingApp } = await supabase
              .from('owner_kyc_applications')
              .select('status, store_name')
              .eq('user_id', user.id)
              .maybeSingle();

            if (existingApp?.status === 'SUBMITTED' || existingApp?.status === 'VIDEO_CALL_SCHEDULED') {
              setSubmittedSuccess(true);
              setLoading(false);
              return;
            }
            if (existingApp?.status === 'APPROVED') {
              router.replace('/owner');
              return;
            }
          }
        } catch {
          // non-blocking existing app check
        }

        let stepData: any = {};
        try {
          const res = await fetch('/api/owner/kyc/draft', { cache: 'no-store' });
          if (res.ok) {
            const json = await res.json().catch(() => ({}));
            stepData = json?.draft?.stepData || {};
          }
        } catch {
          // non-blocking cloud load
        }

        // Reconstruct or merge from local backups
        if (typeof window !== 'undefined') {
          if (!stepData.store) {
            const localStore = localStorage.getItem('gorentls_kyc_store_draft_backup');
            if (localStore) {
              try { stepData.store = JSON.parse(localStore); } catch {}
            }
          }
          if (!stepData.gst) {
            const localGst = localStorage.getItem('gorentls_kyc_gst_draft_backup');
            if (localGst) {
              try { stepData.gst = JSON.parse(localGst); } catch {}
            }
          }
          if (!stepData.payout) {
            const localPayout = localStorage.getItem('gorentls_kyc_payout_draft_backup');
            if (localPayout) {
              try { stepData.payout = JSON.parse(localPayout); } catch {}
            }
          }
        }

        if (!stepData.store && !stepData.gst && !stepData.payout) {
          setMissingStepMessage({
            step: 1,
            label: 'Store Details',
            link: '/dashboard/kyc',
            message: 'Store details and address verification have not been filled.',
          });
          return;
        }

        // Validate completeness of preceding steps
        if (!stepData.store || !stepData.store.storeName) {
          setMissingStepMessage({
            step: 1,
            label: 'Store Details',
            link: '/dashboard/kyc',
            message: 'Store details are incomplete. Please complete Step 1 (Store Details).',
          });
        } else if (!stepData.gst || !stepData.gst.declarationAccepted) {
          setMissingStepMessage({
            step: 2,
            label: 'GST Declaration',
            link: '/dashboard/kyc/gst',
            message: 'GST declaration is missing or unsigned. Please complete Step 2 (GST Declaration).',
          });
        } else if (!stepData.payout || !stepData.payout.primaryUpiId) {
          setMissingStepMessage({
            step: 3,
            label: 'Payout (UPI)',
            link: '/dashboard/kyc/payout',
            message: 'Payout UPI details are incomplete. Please complete Step 3 (Payout).',
          });
        }

        setDraft(stepData);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Error loading draft';
        setError(msg);
      } finally {
        setLoading(false);
      }
    }

    loadDraft();
  }, [router]);

  // 2. Submit Final KYC Application
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    setError(null);

    if (!finalConsentAccepted) {
      toast.error('Please accept the statutory declaration checkbox to submit');
      document.getElementById('statutory-consent')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    const payload: KycSubmissionPayload = {
      store: draft.store,
      gst: draft.gst,
      payout: draft.payout,
      finalConsentAccepted,
    };

    const validation = validateFullKycSubmission(payload);
    if (!validation.valid) {
      setError(validation.error || 'Please correct errors before submitting.');
      toast.error(validation.error || 'Incomplete submission.');
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch('/api/owner/kyc/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'Submission failed. Please try again.');
      }

      toast.success('KYC Application Submitted Successfully! Review in progress.');
      if (typeof window !== 'undefined') {
        localStorage.removeItem('gorentls_kyc_store_draft_backup');
        localStorage.removeItem('gorentls_kyc_gst_draft_backup');
        localStorage.removeItem('gorentls_kyc_payout_draft_backup');
      }
      router.push('/dashboard?kyc_submitted=true');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Submission failed';
      setError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <PageContainer>
        <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
          <p className="text-sm text-text-secondary">Loading KYC application review...</p>
        </div>
      </PageContainer>
    );
  }

  // Success State Confirmation
  if (submittedSuccess) {
    return (
      <PageContainer>
        <div className="max-w-2xl mx-auto py-12 text-center animate-in zoom-in-95 duration-500">
          <div className="w-20 h-20 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center mb-6 shadow-md ring-8 ring-emerald-500/10">
            <CheckCircle2 className="w-10 h-10" />
          </div>

          <Typography variant="h2" className="text-2xl sm:text-3xl font-black text-text-primary">
            Store KYC Submitted for Verification!
          </Typography>

          <p className="text-sm text-text-secondary mt-3 max-w-lg mx-auto leading-relaxed">
            Your store details, statutory GST declaration, and UPI settlement information have been recorded. Our compliance team verifies applications within 24 to 48 hours.
          </p>

          <div className="mt-8 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-left max-w-md mx-auto space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider pb-2 border-b border-slate-100 dark:border-slate-800">
              <Clock className="w-4 h-4" /> Next Steps & Status
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-text-secondary">KYC Status:</span>
              <span className="font-bold text-amber-600 dark:text-amber-400">PENDING VERIFICATION</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-text-secondary">Settlement UPI:</span>
              <span className="font-mono font-bold text-text-primary">{maskUpiId(draft?.payout?.primaryUpiId || '')}</span>
            </div>
            <div className="flex justify-between items-center text-xs">
              <span className="text-text-secondary">GST Status:</span>
              <span className="font-bold text-text-primary uppercase">{draft?.gst?.gstStatus || 'UNREGISTERED'}</span>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap gap-4 justify-center">
            <Button asChild variant="primary" className="rounded-full px-8 bg-brand-primary text-white shadow-md">
              <Link href="/owner">Go to Owner Dashboard</Link>
            </Button>
            <Button asChild variant="outline" className="rounded-full px-6">
              <Link href="/dashboard/listings">Create Listing Drafts</Link>
            </Button>
          </div>
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <div className="max-w-4xl mx-auto pb-24 sm:pb-12">
        {/* Stepper Navigation */}
        <KYCStepper currentStep={3} maxCompletedStep={3} />

        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-2 text-xs font-bold text-brand-primary uppercase tracking-wider mb-1">
            <span>Step 4 of 4</span>
            <span>•</span>
            <span>Final Verification</span>
          </div>
          <Typography variant="h2" className="text-2xl sm:text-3xl font-black text-text-primary">
            Review & Submit KYC Application
          </Typography>
          <p className="text-sm text-text-secondary mt-1">
            Verify all details before submitting. You can click Edit on any section to make adjustments.
          </p>
        </div>

        {/* Incomplete step guard warning */}
        {missingStepMessage && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-sm text-amber-900 dark:text-amber-200 font-bold">Incomplete KYC Step</p>
                <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">{missingStepMessage.message}</p>
              </div>
            </div>
            <Button asChild variant="outline" size="sm" className="rounded-full text-xs shrink-0 border-amber-300">
              <Link href={missingStepMessage.link}>Go to Step {missingStepMessage.step}: {missingStepMessage.label}</Link>
            </Button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 flex items-start gap-3"
          >
            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="text-sm text-rose-800 dark:text-rose-300 font-medium">{error}</div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 pb-28 sm:pb-0">
          {/* Card 1: Store & Verified Location Summary */}
          <Card className="p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand-primary flex items-center justify-center">
                  <Building2 className="w-4 h-4" />
                </div>
                <span className="font-bold text-base text-text-primary">Store & Verified Location</span>
              </div>
              <Button asChild variant="ghost" size="sm" className="rounded-full text-xs text-brand-primary font-semibold">
                <Link href="/dashboard/kyc" className="flex items-center gap-1">
                  <Edit2 className="w-3.5 h-3.5" /> Edit
                </Link>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Store Name</span>
                <span className="font-semibold text-text-primary">{draft?.store?.storeName || '—'}</span>
              </div>
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Store Contact</span>
                <span className="font-semibold text-text-primary">{draft?.store?.storePhone || '—'}</span>
              </div>
              <div className="sm:col-span-2">
                <span className="text-text-secondary block mb-0.5 text-xs">Verified Address</span>
                <span className="font-semibold text-text-primary">
                  {draft?.store?.formattedAddress || draft?.store?.storeAddressLine1 || '—'}
                </span>
              </div>
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Rental Category</span>
                <span className="font-semibold text-text-primary">
                  {draft?.store?.storeType ? draft.store.storeType.replace(/_/g, ' ') : '—'}
                </span>
              </div>
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Aadhaar Front Document</span>
                {draft?.store?.aadhaarFrontUrl ? (
                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Uploaded & Encrypted
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold text-xs">
                    <AlertCircle className="w-3.5 h-3.5" /> Not uploaded
                  </span>
                )}
              </div>
            </div>
          </Card>

          {/* Card 2: GST & Tax Status Summary */}
          <Card className="p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand-primary flex items-center justify-center">
                  <Receipt className="w-4 h-4" />
                </div>
                <span className="font-bold text-base text-text-primary">GST Registration & Statutory Status</span>
              </div>
              <Button asChild variant="ghost" size="sm" className="rounded-full text-xs text-brand-primary font-semibold">
                <Link href="/dashboard/kyc/gst" className="flex items-center gap-1">
                  <Edit2 className="w-3.5 h-3.5" /> Edit
                </Link>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">GST Status</span>
                <span className="font-bold text-text-primary uppercase tracking-wide">
                  {draft?.gst?.gstStatus === 'registered' ? 'Registered Supplier' : 'Unregistered (Turnover < ₹20L)'}
                </span>
              </div>
              {draft?.gst?.gstStatus === 'registered' && (
                <div>
                  <span className="text-text-secondary block mb-0.5 text-xs">GSTIN</span>
                  <span className="font-mono font-bold text-brand-primary">{draft.gst.gstin || '—'}</span>
                </div>
              )}
              {draft?.gst?.gstStatus === 'registered' && (
                <div>
                  <span className="text-text-secondary block mb-0.5 text-xs">Tax Collection Mode</span>
                  <span className="font-semibold text-text-primary">
                    {draft.gst.taxCollection === 'collecting'
                      ? 'Collecting GST on Rentals'
                      : `Not Collecting (${draft.gst.nonCollectionReason || 'Exempt'})`}
                  </span>
                </div>
              )}
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Signed By</span>
                <span className="font-semibold text-text-primary">{draft?.gst?.signedName || '—'}</span>
              </div>
            </div>
          </Card>

          {/* Card 3: Payout Settlement Summary */}
          <Card className="p-6 sm:p-8 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand-primary flex items-center justify-center">
                  <Wallet className="w-4 h-4" />
                </div>
                <span className="font-bold text-base text-text-primary">Payout & Settlement Account</span>
              </div>
              <Button asChild variant="ghost" size="sm" className="rounded-full text-xs text-brand-primary font-semibold">
                <Link href="/dashboard/kyc/payout" className="flex items-center gap-1">
                  <Edit2 className="w-3.5 h-3.5" /> Edit
                </Link>
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs sm:text-sm">
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Settlement Type</span>
                <span className="font-semibold text-text-primary">Instant UPI VPA</span>
              </div>
              <div>
                <span className="text-text-secondary block mb-0.5 text-xs">Primary UPI ID</span>
                <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                  {maskUpiId(draft?.payout?.primaryUpiId || '')}
                </span>
              </div>
              {draft?.payout?.backupUpiId && (
                <div>
                  <span className="text-text-secondary block mb-0.5 text-xs">Backup UPI ID</span>
                  <span className="font-mono text-text-primary">
                    {maskUpiId(draft.payout.backupUpiId)}
                  </span>
                </div>
              )}
            </div>
          </Card>

          {/* Final Consent Checkbox */}
          <Card id="statutory-consent" className="p-6 sm:p-8">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                id="final-consent-checkbox"
                type="checkbox"
                checked={finalConsentAccepted}
                onChange={(e) => setFinalConsentAccepted(e.target.checked)}
                className="w-4 h-4 mt-0.5 rounded text-brand-primary focus:ring-brand-primary"
              />
              <span className="text-xs sm:text-sm text-text-primary font-medium">
                I confirm all the information provided above is accurate, complete, and legally authentic. <span className="text-rose-500">*</span>
              </span>
            </label>
          </Card>

          {/* Desktop Navigation Action Bar */}
          <div className="hidden sm:flex items-center justify-between pt-4">
            <Button asChild variant="outline" className="rounded-full px-6 flex items-center gap-2">
              <Link href="/dashboard/kyc/payout">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back: Payout (UPI)
              </Link>
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={submitting}
              disabled={submitting || !!missingStepMessage}
              className="rounded-full px-10 py-3 bg-brand-primary text-white shadow-lg font-bold text-sm flex items-center gap-2 active:scale-95 duration-100"
            >
              Submit KYC Application <CheckCircle2 className="w-4 h-4 ml-1" />
            </Button>
          </div>

          {/* Sticky Mobile Action Bar */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 z-50 p-3.5 pb-safe bg-surface-base/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-border-subtle flex items-center justify-between gap-3 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
            <Button asChild variant="outline" size="sm" className="rounded-full px-5 min-h-[44px] text-xs font-semibold">
              <Link href="/dashboard/kyc/payout">
                <ArrowLeft className="w-3.5 h-3.5 mr-1 inline" /> Back
              </Link>
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={submitting}
              disabled={submitting || !!missingStepMessage}
              className="rounded-full px-6 min-h-[44px] bg-brand-primary text-white shadow-md font-bold text-xs flex items-center gap-1.5"
            >
              <span>Submit KYC</span>
              <CheckCircle2 className="w-3.5 h-3.5 ml-0.5 inline" />
            </Button>
          </div>
        </form>
      </div>
    </PageContainer>
  );
}
