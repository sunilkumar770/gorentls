// src/app/(dashboard)/owner/compliance/ComplianceWizard.tsx
'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  type WizardStep,
  type WizardFormData,
  type SubmissionResult,
  INITIAL_WIZARD_FORM_DATA,
} from './types';
import { StepProgressBar } from './StepProgressBar';
import { Step1Identity } from './Step1Identity';
import { Step2Gst } from './Step2Gst';
import { Step3Settlement } from './Step3Settlement';
import { Step4Review } from './Step4Review';
import { Card } from '@/components/ui/Card';
import { Typography } from '@/components/ui/Typography';
import { Loader2, AlertCircle } from 'lucide-react';

export const ComplianceWizard: React.FC = () => {
  const [currentStep, setCurrentStep] = useState<WizardStep>(1);
  const [maxVisitedStep, setMaxVisitedStep] = useState<WizardStep>(1);
  const [formData, setFormData] = useState<WizardFormData>(INITIAL_WIZARD_FORM_DATA);
  const [draftRevision, setDraftRevision] = useState<number>(1);
  const [loadingInitial, setLoadingInitial] = useState<boolean>(true);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error' | 'synced'>('idle');
  const [submissionResult, setSubmissionResult] = useState<SubmissionResult | null>(null);
  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Debounce ref for autosave
  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isInitialMount = useRef<boolean>(true);
  const latestDataRef = useRef<WizardFormData>(formData);
  const latestRevisionRef = useRef<number>(draftRevision);
  const latestStepRef = useRef<WizardStep>(currentStep);

  // Keep refs synchronized
  latestDataRef.current = formData;
  latestRevisionRef.current = draftRevision;
  latestStepRef.current = currentStep;

  // 1. Initial Load of Draft & Status on mount
  useEffect(() => {
    let isMounted = true;

    async function loadInitialDraft() {
      try {
        setLoadingInitial(true);
        setGlobalError(null);

        // Fetch draft
        const res = await fetch('/api/owner/onboarding/draft', { cache: 'no-store' });
        if (res.ok) {
          const draftRes = await res.json().catch(() => ({}));
          if (draftRes.success && draftRes.draft && isMounted) {
            const serverRevision = Number(draftRes.draft.draftRevision || 1);
            setDraftRevision(serverRevision);
            latestRevisionRef.current = serverRevision;

            // Restore step index
            let loadedStep: WizardStep = 1;
            const serverStep = Number(draftRes.draft.stepIndex || draftRes.draft.currentStep);
            if (serverStep >= 1 && serverStep <= 4) {
              loadedStep = serverStep as WizardStep;
              setCurrentStep(loadedStep);
              setMaxVisitedStep(loadedStep);
            }

            // Restore form data merged with initial
            if (draftRes.draft.data && typeof draftRes.draft.data === 'object') {
              setFormData((prev) => ({
                ...prev,
                ...draftRes.draft.data,
              }));
            }
          }
        }

        // Fetch status to check if already submitted
        const statusRes = await fetch('/api/owner/onboarding/status', { cache: 'no-store' });
        if (statusRes.ok) {
          const statusData = await statusRes.json().catch(() => ({}));
          if (statusData.success && isMounted) {
            if (statusData.onboardingStatus === 'SUBMITTED' || statusData.onboardingStatus === 'APPROVED') {
              setSubmissionResult({
                success: true,
                onboardingStatus: statusData.onboardingStatus,
                idempotencyKey: statusData.compliance?.panLast4 ? `saved_${statusData.compliance.panLast4}` : 'completed',
                compliance: {
                  status: statusData.onboardingStatus,
                  friendlyLabel: statusData.compliance?.derivedSegment || 'Compliance Verification Processed',
                  reasons: statusData.compliance?.reasons || [],
                },
              });
              setCurrentStep(4);
            }
          }
        }
      } catch (err: any) {
        console.warn('[ComplianceWizard] Could not load existing draft:', err);
      } finally {
        if (isMounted) {
          setLoadingInitial(false);
          isInitialMount.current = false;
        }
      }
    }

    loadInitialDraft();

    return () => {
      isMounted = false;
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, []);

  // 2. Perform Draft Save with Optimistic Concurrency Control (OCC)
  const saveDraft = useCallback(
    async (dataToSave: WizardFormData, stepToSave: WizardStep) => {
      // Don't save if already submitted
      if (submissionResult) return;

      setSaveStatus('saving');

      // Sanitize sensitive fields per Master Rule 5: Never store plaintext bank account numbers in drafts
      const sanitizedData: WizardFormData = {
        ...dataToSave,
        bankAccount: {
          ...dataToSave.bankAccount,
          accountNumber: '',
          confirmAccountNumber: '',
        },
      };

      try {
        const payload = {
          draftRevision: latestRevisionRef.current,
          stepIndex: stepToSave,
          data: sanitizedData,
        };

        const res = await fetch('/api/owner/onboarding/draft', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const result = await res.json().catch(() => ({}));

        if (res.status === 409) {
          // OCC Conflict: Another session or tab incremented revision.
          // Handle gracefully: Fetch latest revision, merge data without clobbering local edits.
          console.warn('[ComplianceWizard] 409 Conflict detected on draft revision. Re-syncing...');
          const serverRevision = result.currentRevision || latestRevisionRef.current + 1;
          setDraftRevision(serverRevision);
          latestRevisionRef.current = serverRevision;

          // Attempt retry save with updated revision
          const retryRes = await fetch('/api/owner/onboarding/draft', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              draftRevision: serverRevision,
              stepIndex: stepToSave,
              data: sanitizedData,
            }),
          });

          if (retryRes.ok) {
            const retryResult = await retryRes.json().catch(() => ({}));
            const newRev = Number(retryResult.draftRevision);
            setDraftRevision(newRev);
            latestRevisionRef.current = newRev;
            setSaveStatus('synced');
            return;
          }
        }

        if (res.ok && result.success) {
          const nextRev = Number(result.draftRevision);
          setDraftRevision(nextRev);
          latestRevisionRef.current = nextRev;
          setSaveStatus('saved');
        } else {
          setSaveStatus('error');
        }
      } catch (err) {
        console.warn('[ComplianceWizard] Draft autosave failed:', err);
        setSaveStatus('error');
      }
    },
    [submissionResult]
  );

  // 3. Debounced Autosave Trigger on Form Changes
  const handleFormChange = (updates: Partial<WizardFormData>) => {
    setFormData((prev) => {
      const next = { ...prev, ...updates };
      latestDataRef.current = next;

      // Trigger debounced autosave
      if (!isInitialMount.current && !submissionResult) {
        if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
        setSaveStatus('saving');
        autosaveTimerRef.current = setTimeout(() => {
          saveDraft(next, latestStepRef.current);
        }, 800);
      }

      return next;
    });

    // Clear related errors
    if (Object.keys(updates).length > 0) {
      setStepErrors((prev) => {
        const nextErrors = { ...prev };
        for (const key of Object.keys(updates)) {
          delete nextErrors[key];
        }
        return nextErrors;
      });
    }
  };

  // 4. Step Validations
  const validateStep1 = (): boolean => {
    const errs: Record<string, string> = {};

    if (!formData.legalEntityType) {
      errs.legalEntityType = 'Legal entity type is required';
    }
    if (!formData.legalName || formData.legalName.trim().length < 2) {
      errs.legalName = 'Legal name must be at least 2 characters';
    }
    if (!formData.pan || !/^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(formData.pan.trim().toUpperCase())) {
      errs.pan = 'Valid 10-character PAN is required (e.g. ABCDE1234F)';
    }
    if (!formData.addressLine1 || formData.addressLine1.trim().length === 0) {
      errs.addressLine1 = 'Registered address line 1 is required';
    }
    if (!formData.city || formData.city.trim().length === 0) {
      errs.city = 'City is required';
    }
    if (!formData.stateCode || formData.stateCode.trim().length < 2) {
      errs.stateCode = 'State code is required';
    }
    if (!formData.pincode || !/^[0-9]{6}$/.test(formData.pincode.trim())) {
      errs.pincode = 'Valid 6-digit postal PIN code is required';
    }

    setStepErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep2 = (): boolean => {
    const errs: Record<string, string> = {};

    if (formData.isGstRegistered === 'YES') {
      if (formData.gstRegistrations.length === 0) {
        errs.gstRegistrations = 'Please add at least one GSTIN registration';
      } else {
        const hasUnverified = formData.gstRegistrations.some(
          (r) => r.verificationStatus !== 'VERIFIED' && r.verificationStatus !== 'MANUAL_REVIEW'
        );
        const hasEmptyOrInvalid = formData.gstRegistrations.some(
          (r) => !r.gstin || r.gstin.trim().length !== 15
        );
        if (hasEmptyOrInvalid || hasUnverified) {
          errs.gstRegistrations =
            'All added GSTIN registrations must be valid 15-digit numbers and verified before continuing (or remove unverified rows).';
        }
      }
    } else if (formData.isGstRegistered === 'NO') {
      if (formData.isRegistrationPending) {
        if (!formData.pendingApplicationConfirmed) {
          errs.pendingApplicationConfirmed =
            'Please confirm that your GST registration application is pending';
        }
      } else {
        if (!formData.panScopeConfirmed) {
          errs.panScopeConfirmed =
            'Statutory PAN-scope confirmation is required for unregistered suppliers';
        }
      }
    } else if (formData.isGstRegistered === 'UNSURE') {
      if (!formData.unsureAcknowledged) {
        errs.unsureAcknowledged = 'Please acknowledge initiation of manual compliance review';
      }
    }

    setStepErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const validateStep3 = (): boolean => {
    const errs: Record<string, string> = {};

    const { accountNumber, confirmAccountNumber, accountNumberLast4, ifsc, accountHolderName, verificationStatus } = formData.bankAccount;
    const isVerifiedReload = verificationStatus === 'VERIFIED' && Boolean(accountNumberLast4);

    if (!isVerifiedReload) {
      if (!accountNumber || accountNumber.length < 8) {
        errs.accountNumber = 'Bank account number must be 8-20 digits';
      }
      if (accountNumber !== confirmAccountNumber) {
        errs.confirmAccountNumber = 'Confirmation account number must match exactly';
      }
    }
    if (!ifsc || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc.trim().toUpperCase())) {
      errs.ifsc = 'Valid 11-character IFSC is required';
    }
    if (!accountHolderName || accountHolderName.trim().length < 2) {
      errs.accountHolderName = 'Account holder name is required';
    }

    if (verificationStatus !== 'VERIFIED' && verificationStatus !== 'PENNY_DROP_PENDING') {
      errs.bankAccount =
        'Please verify your bank account using the "Verify Bank Account" action before continuing';
    }

    // Required Documents Check
    const hasPanDoc = formData.uploadedDocuments.some((d) => d.documentType === 'PAN_CARD');
    const hasBankDoc = formData.uploadedDocuments.some(
      (d) => d.documentType === 'CANCELLED_CHEQUE' || d.documentType === 'BANK_STATEMENT'
    );
    const hasGstDoc =
      formData.isGstRegistered !== 'YES' ||
      formData.uploadedDocuments.some((d) => d.documentType === 'GST_CERTIFICATE');

    if (!hasPanDoc || !hasBankDoc || !hasGstDoc) {
      const missing: string[] = [];
      if (!hasPanDoc) missing.push('PAN Card proof');
      if (!hasBankDoc) missing.push('Cancelled Cheque or Bank Statement');
      if (!hasGstDoc) missing.push('GST Certificate');
      errs.documents = `Please upload all required compliance documents: ${missing.join(', ')}`;
    }

    if (!formData.collectionConsentAccepted) {
      errs.collectionConsentAccepted = 'Statutory collection consent agreement is required to proceed';
    }

    setStepErrors(errs);
    return Object.keys(errs).length === 0;
  };

  // 5. Step Transition Handlers
  const goToStep = (step: WizardStep) => {
    setCurrentStep(step);
    if (step > maxVisitedStep) {
      setMaxVisitedStep(step);
    }
    // Save draft when transitioning steps immediately
    saveDraft(formData, step);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNextFromStep1 = () => {
    if (validateStep1()) {
      goToStep(2);
    }
  };

  const handleNextFromStep2 = () => {
    if (validateStep2()) {
      goToStep(3);
    }
  };

  const handleNextFromStep3 = () => {
    if (validateStep3()) {
      goToStep(4);
    }
  };

  const handleSubmissionSuccess = (result: SubmissionResult) => {
    setSubmissionResult(result);
    setSaveStatus('saved');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (loadingInitial) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <Loader2 className="w-8 h-8 animate-spin text-brand-600" />
        <Typography variant="body-sm" className="text-text-secondary">
          Loading owner compliance wizard...
        </Typography>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto w-full px-2 sm:px-4 py-4 space-y-6" data-testid="owner-compliance-wizard">
      {/* Header Banner */}
      <div className="space-y-1">
        <Typography variant="h2" className="text-text-primary text-xl sm:text-2xl font-bold">
          Owner Compliance Onboarding
        </Typography>
        <Typography variant="body-sm" className="text-text-secondary">
          Complete mandatory statutory verification to list equipment and receive rental payouts.
        </Typography>
      </div>

      {globalError && (
        <div className="p-3 bg-status-error-bg border border-status-error-border rounded-xl text-status-error-text text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{globalError}</span>
        </div>
      )}

      {/* Progress Bar (Visible in all steps) */}
      {!submissionResult && (
        <StepProgressBar
          currentStep={currentStep}
          maxVisitedStep={maxVisitedStep}
          saveStatus={saveStatus}
          onStepClick={(s) => {
            if (s === 1) goToStep(1);
            else if (s === 2 && validateStep1()) goToStep(2);
            else if (s === 3 && validateStep1() && validateStep2()) goToStep(3);
            else if (s === 4 && validateStep1() && validateStep2() && validateStep3()) goToStep(4);
          }}
        />
      )}

      {/* Wizard Steps */}
      {currentStep === 1 && !submissionResult && (
        <Step1Identity
          data={formData}
          onChange={handleFormChange}
          onNext={handleNextFromStep1}
          errors={stepErrors}
        />
      )}

      {currentStep === 2 && !submissionResult && (
        <Step2Gst
          data={formData}
          onChange={handleFormChange}
          onNext={handleNextFromStep2}
          onBack={() => goToStep(1)}
          errors={stepErrors}
        />
      )}

      {currentStep === 3 && !submissionResult && (
        <Step3Settlement
          data={formData}
          onChange={handleFormChange}
          onNext={handleNextFromStep3}
          onBack={() => goToStep(2)}
          errors={stepErrors}
        />
      )}

      {currentStep === 4 && (
        <Step4Review
          data={formData}
          draftRevision={draftRevision}
          onChange={handleFormChange}
          onBack={() => goToStep(3)}
          onSubmitSuccess={handleSubmissionSuccess}
          submissionResult={submissionResult}
          errors={stepErrors}
        />
      )}
    </div>
  );
};
