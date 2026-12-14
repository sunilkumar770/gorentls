// src/app/(dashboard)/owner/compliance/Step2Gst.tsx
import React, { useState } from 'react';
import { type WizardFormData, type WizardGstinItem } from './types';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Typography } from '@/components/ui/Typography';
import { GST_STATE_CODE_MAP, validateGstin } from '@/lib/compliance/gstin';
import {
  FileText, Plus, Trash2, CheckCircle2, AlertCircle,
  HelpCircle, ArrowLeft, ArrowRight, ShieldCheck, Loader2
} from 'lucide-react';

interface Step2GstProps {
  data: WizardFormData;
  onChange: (updates: Partial<WizardFormData>) => void;
  onNext: () => void;
  onBack: () => void;
  errors: Record<string, string>;
}

export const Step2Gst: React.FC<Step2GstProps> = ({
  data,
  onChange,
  onNext,
  onBack,
  errors,
}) => {
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const stateOptions = Object.entries(GST_STATE_CODE_MAP)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([code, meta]) => ({
      value: code,
      label: `${code} - ${meta.name}`,
    }));

  // Add a new empty GSTIN row
  const handleAddGstin = () => {
    const defaultState = data.stateCode || '36';
    const newItem: WizardGstinItem = {
      id: crypto.randomUUID ? crypto.randomUUID() : `gst_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      gstin: '',
      stateCode: defaultState,
      tradeName: '',
      verificationStatus: 'UNVERIFIED',
      isPrimaryForState: data.gstRegistrations.length === 0,
    };
    onChange({ gstRegistrations: [...data.gstRegistrations, newItem] });
  };

  // Remove a GSTIN row (only allowed if not verified)
  const handleRemoveGstin = (id: string) => {
    const updated = data.gstRegistrations.filter((item) => item.id !== id);
    onChange({ gstRegistrations: updated });
  };

  // Update a GSTIN field
  const handleUpdateGstin = (id: string, updates: Partial<WizardGstinItem>) => {
    const updated = data.gstRegistrations.map((item) => {
      if (item.id === id) {
        const next = { ...item, ...updates };
        // If GSTIN changed, auto-update stateCode from first 2 chars if valid
        if (updates.gstin && updates.gstin.length >= 2) {
          const prefix = updates.gstin.substring(0, 2);
          if (GST_STATE_CODE_MAP[prefix]) {
            next.stateCode = prefix;
          }
        }
        return next;
      }
      return item;
    });
    onChange({ gstRegistrations: updated });
  };

  // Verify single GSTIN via /api/owner/onboarding/verify-gstin
  const handleVerifyGstin = async (item: WizardGstinItem) => {
    const cleanGstin = item.gstin.trim().toUpperCase();
    const cleanState = item.stateCode.trim();

    // Local pre-validation
    const validation = validateGstin(cleanGstin, cleanState);
    if (!validation.isValid) {
      handleUpdateGstin(item.id, {
        errorMessage: validation.error || 'Invalid GSTIN format or checksum',
      });
      return;
    }

    setVerifyingId(item.id);
    handleUpdateGstin(item.id, { errorMessage: undefined });

    try {
      const res = await fetch('/api/owner/onboarding/verify-gstin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gstin: cleanGstin,
          stateCode: cleanState,
          tradeName: item.tradeName || undefined,
        }),
      });

      const result = await res.json().catch(() => ({}));

      if (res.ok && result.success) {
        handleUpdateGstin(item.id, {
          gstin: cleanGstin,
          stateCode: cleanState,
          verificationStatus: result.verificationStatus || 'VERIFIED',
          legalBusinessName: result.legalBusinessName || data.legalName,
          tradeName: result.tradeName || item.tradeName,
          referenceId: result.referenceId,
          verifiedAt: new Date().toISOString(),
          errorMessage: undefined,
        });
      } else {
        handleUpdateGstin(item.id, {
          verificationStatus: 'FAILED',
          errorMessage: result.error || 'GSTIN verification failed. Please verify with tax records.',
        });
      }
    } catch (err: any) {
      handleUpdateGstin(item.id, {
        verificationStatus: 'MANUAL_REVIEW',
        errorMessage: 'Network verification timed out. Item queued for compliance manual review.',
      });
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="wizard-step-2">
      <div>
        <Typography variant="h3" className="text-text-primary">
          Step 2: GST Registration & Declarations
        </Typography>
        <Typography variant="body-sm" className="text-text-secondary mt-1">
          Indian Goods and Services Tax (GST) status and statutory turnover declarations.
        </Typography>
      </div>

      <Card padding="lg" className="space-y-6 bg-surface-base border border-border-subtle shadow-sm">
        {/* Core Question: Are you registered under GST? */}
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-text-primary">
            Are you registered under GST? <span className="text-status-error-text">*</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { value: 'YES', label: 'Yes, Registered', desc: 'Hold one or more state GSTINs' },
              { value: 'NO', label: 'No, Unregistered', desc: 'Turnover below threshold or pending' },
              { value: 'UNSURE', label: 'Unsure / Review', desc: 'Require compliance assistance' },
            ].map((opt) => {
              const isSelected = data.isGstRegistered === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChange({ isGstRegistered: opt.value as any })}
                  className={`p-4 rounded-xl border text-left transition-all ${
                    isSelected
                      ? 'border-brand-600 bg-brand-50/50 ring-2 ring-brand-500/20 dark:bg-brand-950/30 dark:border-brand-500'
                      : 'border-border-subtle hover:border-border-default bg-surface-lowest'
                  }`}
                >
                  <div className="font-semibold text-sm text-text-primary">{opt.label}</div>
                  <div className="text-xs text-text-tertiary mt-1">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* BRANCH 1: YES (Registered under GST) */}
        {data.isGstRegistered === 'YES' && (
          <div className="space-y-5 pt-4 border-t border-border-subtle" data-testid="gst-registered-section">
            <div className="flex items-center justify-between">
              <div>
                <Typography variant="h4" className="text-text-primary">
                  State-Specific GSTIN Registrations
                </Typography>
                <Typography variant="body-xs" className="text-text-tertiary">
                  Add all state GSTIN registrations applicable to your rental operations.
                </Typography>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddGstin}
                leftIcon={<Plus className="w-3.5 h-3.5" />}
              >
                Add GSTIN
              </Button>
            </div>

            {data.gstRegistrations.length === 0 ? (
              <div className="p-6 border border-dashed border-border-subtle rounded-xl text-center space-y-3">
                <FileText className="w-8 h-8 text-text-tertiary mx-auto" />
                <p className="text-sm text-text-secondary">No GSTIN registrations added yet.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddGstin}
                  leftIcon={<Plus className="w-3.5 h-3.5" />}
                >
                  Add Your Primary GSTIN
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                {data.gstRegistrations.map((item, idx) => {
                  const isVerified = item.verificationStatus === 'VERIFIED';
                  const isManualReview = item.verificationStatus === 'MANUAL_REVIEW';
                  const isVerifying = verifyingId === item.id;
                  const isLocked = isVerified; // Verified fields become read-only

                  return (
                    <Card
                      key={item.id}
                      padding="md"
                      className={`space-y-4 border ${
                        isVerified
                          ? 'border-status-success-border bg-status-success-bg/10'
                          : isManualReview
                          ? 'border-status-warning-border bg-status-warning-bg/10'
                          : 'border-border-subtle bg-surface-lowest'
                      }`}
                    >
                      <div className="flex items-center justify-between pb-2 border-b border-border-subtle">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-text-tertiary">#{idx + 1}</span>
                          <span className="text-sm font-semibold text-text-primary">
                            {GST_STATE_CODE_MAP[item.stateCode]?.name || `State ${item.stateCode}`} Registration
                          </span>
                          {isVerified && (
                            <Badge variant="success" size="sm" dot>
                              Verified
                            </Badge>
                          )}
                          {isManualReview && (
                            <Badge variant="warning" size="sm" dot>
                              Manual Review Queued
                            </Badge>
                          )}
                        </div>
                        {!isLocked && data.gstRegistrations.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveGstin(item.id)}
                            className="text-status-error-text hover:text-red-700 p-1 text-xs flex items-center gap-1"
                            title="Remove GSTIN"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span className="hidden sm:inline">Remove</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <Input
                          label="15-Digit GSTIN"
                          placeholder="36ABCDE1234F1Z5"
                          value={item.gstin}
                          disabled={isLocked || isVerifying}
                          readOnly={isLocked}
                          onChange={(e) =>
                            handleUpdateGstin(item.id, {
                              gstin: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 15),
                            })
                          }
                          hint={isLocked ? 'Verified & Locked' : 'Format: State + PAN + Entity + Z + Checksum'}
                        />

                        <Select
                          label="GST State Jurisdiction"
                          options={stateOptions}
                          value={item.stateCode}
                          disabled={isLocked || isVerifying}
                          onChange={(e) => handleUpdateGstin(item.id, { stateCode: e.target.value })}
                          hint="Matches first 2 digits of GSTIN"
                        />

                        <Input
                          label="Trade Name (Optional)"
                          placeholder="Operating Trade Name"
                          value={item.tradeName || ''}
                          disabled={isLocked || isVerifying}
                          readOnly={isLocked}
                          onChange={(e) => handleUpdateGstin(item.id, { tradeName: e.target.value })}
                          hint="As registered with GSTN"
                        />
                      </div>

                      {item.legalBusinessName && (
                        <p className="text-xs text-text-secondary bg-surface-subtle p-2 rounded-lg">
                          <strong>Registered Legal Business Name:</strong> {item.legalBusinessName}
                        </p>
                      )}

                      {item.errorMessage && (
                        <p className="text-xs text-status-error-text flex items-center gap-1">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          {item.errorMessage}
                        </p>
                      )}

                      {/* Verify Action Button */}
                      {!isLocked && (
                        <div className="flex justify-end pt-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            loading={isVerifying}
                            disabled={item.gstin.length !== 15 || isVerifying}
                            onClick={() => handleVerifyGstin(item)}
                            leftIcon={!isVerifying ? <ShieldCheck className="w-4 h-4 text-brand-600" /> : undefined}
                          >
                            Verify GSTIN
                          </Button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
            {errors.gstRegistrations && (
              <p className="text-xs text-status-error-text">{errors.gstRegistrations}</p>
            )}
          </div>
        )}

        {/* BRANCH 2: NO (Unregistered under GST) */}
        {data.isGstRegistered === 'NO' && (
          <div className="space-y-5 pt-4 border-t border-border-subtle" data-testid="gst-unregistered-section">
            {/* Sub-question: Is registration pending? */}
            <div className="p-4 rounded-xl bg-surface-lowest border border-border-subtle space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(data.isRegistrationPending)}
                  onChange={(e) => onChange({ isRegistrationPending: e.target.checked })}
                  className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
                />
                <div>
                  <span className="text-sm font-semibold text-text-primary">
                    Is a registration application pending with GST authorities?
                  </span>
                  <p className="text-xs text-text-tertiary mt-0.5">
                    Check if you have submitted an application for GST registration and are awaiting allotment of ARN/GSTIN.
                  </p>
                </div>
              </label>
            </div>

            {/* If pending: Pending application statutory confirmation */}
            {data.isRegistrationPending && (
              <div className="p-4 rounded-xl bg-surface-subtle/50 border border-border-subtle space-y-3" data-testid="pending-application-confirmation-section">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    id="pending-application-confirmed-checkbox"
                    type="checkbox"
                    checked={Boolean(data.pendingApplicationConfirmed)}
                    onChange={(e) => onChange({ pendingApplicationConfirmed: e.target.checked })}
                    className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
                  />
                  <div>
                    <span className="text-xs font-semibold text-text-primary">
                      Statutory pending application confirmation: I confirm that a formal GST registration application has been submitted and is currently pending allotment with tax authorities. <span className="text-status-error-text">*</span>
                    </span>
                    <p className="text-xs text-text-tertiary mt-0.5">
                      Your account will be provisionally registered and subject to compliance verification upon ARN/GSTIN issuance.
                    </p>
                  </div>
                </label>
                {errors.pendingApplicationConfirmed && (
                  <p className="text-xs text-status-error-text">{errors.pendingApplicationConfirmed}</p>
                )}
              </div>
            )}

            {/* If unregistered and NOT pending: Turnover Declarations */}
            {!data.isRegistrationPending && (
              <div className="space-y-4 p-5 rounded-xl bg-surface-subtle/50 border border-border-subtle" data-testid="turnover-declarations-section">
                <div className="flex items-start gap-3">
                  <HelpCircle className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <Typography variant="h4" className="text-text-primary text-sm font-semibold">
                      Statutory Turnover Declaration (PAN Scope)
                    </Typography>
                    <p className="text-xs text-text-secondary leading-relaxed font-medium" data-testid="turnover-help-text">
                      Aggregate turnover is PAN-wide across India from all sources and platforms, not just GoRentls earnings.
                    </p>
                  </div>
                </div>

                <div className="space-y-3 pt-2">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(data.turnoverDeclaredBelowThreshold)}
                      onChange={(e) => onChange({ turnoverDeclaredBelowThreshold: e.target.checked })}
                      className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
                    />
                    <span className="text-xs text-text-secondary">
                      I declare that my aggregate turnover across India is below the statutory threshold for GST registration (₹20 Lakhs / ₹40 Lakhs as applicable under Section 22 of the CGST Act).
                    </span>
                  </label>

                  <label className="flex items-start gap-3 cursor-pointer" data-testid="pan-scope-checkbox-label">
                    <input
                      id="pan-scope-confirmed-checkbox"
                      type="checkbox"
                      checked={Boolean(data.panScopeConfirmed)}
                      onChange={(e) => onChange({ panScopeConfirmed: e.target.checked })}
                      className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
                    />
                    <span className="text-xs font-semibold text-text-primary">
                      Statutory PAN-scope confirmation: I confirm that this turnover declaration covers all turnover associated with my PAN across all businesses, locations, and platforms throughout India. <span className="text-status-error-text">*</span>
                    </span>
                  </label>
                  {errors.panScopeConfirmed && (
                    <p className="text-xs text-status-error-text">{errors.panScopeConfirmed}</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* BRANCH 3: UNSURE (Compliance manual review) */}
        {data.isGstRegistered === 'UNSURE' && (
          <div className="space-y-4 pt-4 border-t border-border-subtle" data-testid="gst-unsure-section">
            <div className="p-4 rounded-xl bg-status-warning-bg/20 border border-status-warning-border space-y-2">
              <div className="flex items-center gap-2 text-status-warning-text font-semibold text-sm">
                <AlertCircle className="w-5 h-5 shrink-0" />
                Compliance Manual Review Initiated
              </div>
              <p className="text-xs text-text-secondary leading-relaxed">
                Clear guidance: Because your GST registration status is uncertain, a compliance manual review will be initiated. Our dedicated tax compliance officer will evaluate your business activity and advise on appropriate registration or exemption status before rental payouts are activated.
              </p>
            </div>

            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(data.unsureAcknowledged)}
                onChange={(e) => onChange({ unsureAcknowledged: e.target.checked })}
                className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
              />
              <span className="text-xs font-medium text-text-secondary">
                I understand and agree to initiate a compliance manual review for my account. <span className="text-status-error-text">*</span>
              </span>
            </label>
            {errors.unsureAcknowledged && (
              <p className="text-xs text-status-error-text">{errors.unsureAcknowledged}</p>
            )}
          </div>
        )}
      </Card>

      {/* Navigation Buttons */}
      <div className="flex items-center justify-between pt-4">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          leftIcon={<ArrowLeft className="w-4 h-4" />}
          className="px-6 py-2.5"
        >
          Back
        </Button>
        <Button
          type="button"
          onClick={onNext}
          rightIcon={<ArrowRight className="w-4 h-4" />}
          className="px-6 py-2.5"
        >
          Continue to Settlement & Bank
        </Button>
      </div>
    </div>
  );
};
