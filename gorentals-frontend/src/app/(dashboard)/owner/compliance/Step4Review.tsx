// src/app/(dashboard)/owner/compliance/Step4Review.tsx
import React, { useState } from 'react';
import { type WizardFormData, type SubmissionResult, GST_STATE_CODE_MAP, COMPLIANCE_RULE_VERSION } from './types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Typography } from '@/components/ui/Typography';
import {
  CheckCircle2, AlertCircle, Building2, CreditCard,
  FileCheck2, ShieldCheck, ArrowLeft, Send, Sparkles,
  ArrowRight, ExternalLink
} from 'lucide-react';
import Link from 'next/link';

interface Step4ReviewProps {
  data: WizardFormData;
  draftRevision: number;
  onChange: (updates: Partial<WizardFormData>) => void;
  onBack: () => void;
  onSubmitSuccess: (result: SubmissionResult) => void;
  submissionResult: SubmissionResult | null;
  errors: Record<string, string>;
}

// Helper to generate RFC 4122 UUID v4
function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export const Step4Review: React.FC<Step4ReviewProps> = ({
  data,
  draftRevision,
  onChange,
  onBack,
  onSubmitSuccess,
  submissionResult,
  errors,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Mask PAN: ABCDE****F
  const maskedPan = data.pan
    ? `${data.pan.slice(0, 5)}****${data.pan.slice(9)}`
    : 'Not provided';

  // Mask Bank Account: •••• •••• 1234
  const maskedBank = data.bankAccount.accountNumberLast4
    ? `•••• •••• ${data.bankAccount.accountNumberLast4}`
    : data.bankAccount.accountNumber
    ? `•••• •••• ${data.bankAccount.accountNumber.slice(-4)}`
    : 'Not provided';

  const handleSubmit = async () => {
    setSubmitError(null);

    if (!data.statutoryTruthAccepted || !data.penaltiesAcknowledged) {
      setSubmitError('Please acknowledge both statutory declarations before submitting.');
      return;
    }

    setSubmitting(true);

    try {
      // Determine declaredGstStatus
      let declaredGstStatus: 'REGISTERED' | 'UNREGISTERED' | 'REGISTRATION_PENDING' | 'UNSURE' = 'UNREGISTERED';
      if (data.isGstRegistered === 'YES') {
        declaredGstStatus = 'REGISTERED';
      } else if (data.isGstRegistered === 'NO') {
        declaredGstStatus = data.isRegistrationPending ? 'REGISTRATION_PENDING' : 'UNREGISTERED';
      } else {
        declaredGstStatus = 'UNSURE';
      }

      const idempotencyKey = generateUuid();
      const consentId = generateUuid();

      const payload = {
        draftRevision,
        idempotencyKey,
        consentIds: [consentId],
        facts: {
          legalEntityType: data.legalEntityType,
          declaredGstStatus,
          pan: data.pan.trim().toUpperCase(),
          panHolderName: data.legalName.trim(),
          gstRegistrations:
            data.isGstRegistered === 'YES' && data.gstRegistrations.length > 0
              ? data.gstRegistrations.map((r) => ({
                  gstin: r.gstin.trim().toUpperCase(),
                  stateCode: r.stateCode.trim(),
                  isPrimaryForState: r.isPrimaryForState ?? true,
                }))
              : undefined,
          turnoverDeclaredBelowThreshold:
            data.isGstRegistered === 'NO' ? Boolean(data.turnoverDeclaredBelowThreshold) : undefined,
          panScopeConfirmed:
            data.isGstRegistered === 'NO' ? Boolean(data.panScopeConfirmed) : undefined,
          expectedTurnoverAnnual: data.expectedTurnoverAnnual || undefined,
          supplyStates: [data.stateCode],
          requestedPaymentModel: data.requestedPaymentModel,
          bankVerificationToken: data.bankAccount.referenceId || undefined,
        },
      };

      const res = await fetch('/api/owner/onboarding/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));

      if (res.ok && result.success) {
        onSubmitSuccess(result);
      } else {
        setSubmitError(result.error || 'Submission failed. Please check validation requirements.');
      }
    } catch (err: any) {
      setSubmitError(err.message || 'Network error while submitting onboarding verification.');
    } finally {
      setSubmitting(false);
    }
  };

  // SUCCESS POST-SUBMISSION STATE
  if (submissionResult) {
    return (
      <div className="space-y-6" data-testid="wizard-submission-success">
        <Card padding="lg" className="bg-surface-base border border-status-success-border text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-status-success-bg/30 text-status-success-text flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-10 h-10 text-status-success-text" />
          </div>

          <div className="space-y-2">
            <Typography variant="h2" className="text-text-primary">
              Compliance Verification Submitted
            </Typography>
            <div
              className="inline-block px-4 py-1.5 rounded-full bg-brand-50 border border-brand-200 text-brand-700 font-semibold text-sm dark:bg-brand-950/40 dark:border-brand-800"
              data-testid="owner-friendly-label"
            >
              {submissionResult.compliance.friendlyLabel}
            </div>
          </div>

          <p className="text-sm text-text-secondary max-w-lg mx-auto leading-relaxed">
            Your legal identity, GST details, bank settlement preference, and compliance documents have been recorded.
            Our compliance engine has processed your submission under regulatory framework rules ({COMPLIANCE_RULE_VERSION}).
          </p>

          <div className="p-4 bg-surface-subtle rounded-xl text-left text-xs space-y-2 max-w-md mx-auto">
            <div className="flex justify-between">
              <span className="text-text-tertiary">Submission Status:</span>
              <span className="font-semibold text-text-primary">{submissionResult.onboardingStatus}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-tertiary">Verification Reference:</span>
              <span className="font-mono text-text-secondary">{submissionResult.idempotencyKey.slice(0, 8)}...</span>
            </div>
            {submissionResult.compliance.reasons?.length > 0 && (
              <div className="pt-2 border-t border-border-subtle">
                <span className="text-text-tertiary block mb-1">Status Notes:</span>
                <ul className="list-disc pl-4 space-y-0.5 text-text-secondary">
                  {submissionResult.compliance.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link href="/dashboard" className="w-full sm:w-auto">
              <Button type="button" variant="primary" fullWidth rightIcon={<ArrowRight className="w-4 h-4" />}>
                Go to Owner Dashboard
              </Button>
            </Link>
            <Link href="/owner/profile" className="w-full sm:w-auto">
              <Button type="button" variant="outline" fullWidth>
                View Compliance Profile
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  // REVIEW & SUBMISSION STATE
  return (
    <div className="space-y-6" data-testid="wizard-step-4">
      <div>
        <Typography variant="h3" className="text-text-primary">
          Step 4: Review Facts & Statutory Declarations
        </Typography>
        <Typography variant="body-sm" className="text-text-secondary mt-1">
          Review all verified compliance data before atomic submission to the regulatory engine.
        </Typography>
      </div>

      <Card padding="lg" className="space-y-6 bg-surface-base border border-border-subtle shadow-sm">
        {/* Source Facts Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* 1. Entity & Identity */}
          <div className="p-4 rounded-xl bg-surface-lowest border border-border-subtle space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
              <Building2 className="w-4 h-4 text-brand-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-text-tertiary">
                Entity & Legal Identity
              </span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-text-tertiary">Entity Type:</span>
                <span className="font-semibold text-text-primary">{data.legalEntityType}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Legal Name:</span>
                <span className="font-semibold text-text-primary">{data.legalName || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">PAN:</span>
                <span className="font-mono font-semibold text-text-primary">{maskedPan}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Jurisdiction State:</span>
                <span className="font-semibold text-text-primary">
                  {GST_STATE_CODE_MAP[data.stateCode]?.name || data.stateCode}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">City & PIN:</span>
                <span className="font-semibold text-text-primary">
                  {data.city ? `${data.city}, ${data.pincode}` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* 2. GST Status */}
          <div className="p-4 rounded-xl bg-surface-lowest border border-border-subtle space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
              <FileCheck2 className="w-4 h-4 text-brand-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-text-tertiary">
                GST Registration Facts
              </span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-text-tertiary">Declared Status:</span>
                <Badge
                  variant={data.isGstRegistered === 'YES' ? 'success' : 'neutral'}
                  size="xs"
                >
                  {data.isGstRegistered === 'YES'
                    ? 'Registered'
                    : data.isRegistrationPending
                    ? 'Registration Pending'
                    : data.isGstRegistered === 'NO'
                    ? 'Turnover Exempt'
                    : 'Unsure (Review)'}
                </Badge>
              </div>

              {data.isGstRegistered === 'YES' && (
                <div className="space-y-1 pt-1">
                  <span className="text-text-tertiary">Verified GSTINs:</span>
                  {data.gstRegistrations.map((g) => (
                    <div key={g.id} className="flex items-center justify-between pl-2 text-[11px]">
                      <span className="font-mono text-text-primary">{g.gstin}</span>
                      <span className="text-status-success-text font-semibold">{g.verificationStatus}</span>
                    </div>
                  ))}
                </div>
              )}

              {data.isGstRegistered === 'NO' && !data.isRegistrationPending && (
                <div className="pt-1 space-y-1 text-text-secondary">
                  <div className="flex items-center gap-1 text-status-success-text font-medium">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>PAN-Scope Turnover Confirmed</span>
                  </div>
                  <p className="text-[11px] text-text-tertiary">
                    Turnover aggregate declared below threshold across India.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* 3. Settlement & Bank */}
          <div className="p-4 rounded-xl bg-surface-lowest border border-border-subtle space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
              <CreditCard className="w-4 h-4 text-brand-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-text-tertiary">
                Settlement & Banking
              </span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-text-tertiary">Settlement Model:</span>
                <span className="font-semibold text-text-primary">
                  {data.requestedPaymentModel === 'GORENTLS_COLLECTS'
                    ? 'Platform Escrow Collection'
                    : 'Direct Owner Collection'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Bank Account:</span>
                <span className="font-mono font-semibold text-text-primary">{maskedBank}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">IFSC:</span>
                <span className="font-mono font-semibold text-text-primary">{data.bankAccount.ifsc || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Account Holder:</span>
                <span className="font-semibold text-text-primary">{data.bankAccount.accountHolderName || '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-text-tertiary">Bank Status:</span>
                <Badge
                  variant={data.bankAccount.verificationStatus === 'VERIFIED' ? 'success' : 'warning'}
                  size="xs"
                >
                  {data.bankAccount.verificationStatus || 'UNVERIFIED'}
                </Badge>
              </div>
            </div>
          </div>

          {/* 4. Uploaded Documents */}
          <div className="p-4 rounded-xl bg-surface-lowest border border-border-subtle space-y-3">
            <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
              <ShieldCheck className="w-4 h-4 text-brand-600" />
              <span className="text-xs font-bold uppercase tracking-wider text-text-tertiary">
                Encrypted Documents
              </span>
            </div>
            <div className="space-y-1.5 text-xs">
              {data.uploadedDocuments.length === 0 ? (
                <p className="text-text-muted">No documents uploaded.</p>
              ) : (
                data.uploadedDocuments.map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between">
                    <span className="text-text-secondary truncate max-w-[140px]">{doc.fileName}</span>
                    <Badge variant="success" size="xs">
                      {doc.documentType.replace('_', ' ')}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Statutory Declarations Checkboxes */}
        <div className="p-5 rounded-xl bg-surface-subtle/60 border border-border-subtle space-y-4">
          <Typography variant="h4" className="text-text-primary text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-brand-600" />
            Statutory Legal Declarations
          </Typography>

          <div className="space-y-3">
            <label className="flex items-start gap-3 cursor-pointer" data-testid="statutory-truth-label">
              <input
                id="statutory-truth-checkbox"
                type="checkbox"
                checked={Boolean(data.statutoryTruthAccepted)}
                onChange={(e) => onChange({ statutoryTruthAccepted: e.target.checked })}
                className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
              />
              <span className="text-xs text-text-secondary leading-relaxed">
                I solemnly declare and certify under penalty of perjury that all legal, corporate, tax, and banking information submitted herein is true, correct, and complete. <span className="text-status-error-text">*</span>
              </span>
            </label>

            <label className="flex items-start gap-3 cursor-pointer" data-testid="penalties-acknowledged-label">
              <input
                id="penalties-acknowledged-checkbox"
                type="checkbox"
                checked={Boolean(data.penaltiesAcknowledged)}
                onChange={(e) => onChange({ penaltiesAcknowledged: e.target.checked })}
                className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
              />
              <span className="text-xs text-text-secondary leading-relaxed">
                I acknowledge that furnishing false, fraudulent, or misrepresented tax or banking particulars violates platform terms of service and applicable statutory law (including the CGST Act 2017 and Income Tax Act 1961). <span className="text-status-error-text">*</span>
              </span>
            </label>
          </div>
        </div>

        {submitError && (
          <p className="text-xs text-status-error-text flex items-center gap-1.5" role="alert">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {submitError}
          </p>
        )}
      </Card>

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          disabled={submitting}
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          className="px-6 py-2.5"
        >
          Back to Settlement
        </Button>
        <Button
          type="button"
          variant="primary"
          loading={submitting}
          disabled={submitting || !data.statutoryTruthAccepted || !data.penaltiesAcknowledged}
          onClick={handleSubmit}
          rightIcon={!submitting ? <Send className="w-4 h-4" /> : undefined}
          className="px-8 py-2.5"
          data-testid="submit-compliance-button"
        >
          Submit Compliance Verification
        </Button>
      </div>
    </div>
  );
};
