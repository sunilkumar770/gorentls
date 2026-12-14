// src/app/(dashboard)/owner/compliance/Step3Settlement.tsx
import React, { useState, useRef } from 'react';
import { type WizardFormData, type UploadedDocType, type WizardUploadedDoc, COMPLIANCE_RULE_VERSION } from './types';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Typography } from '@/components/ui/Typography';
import {
  CreditCard, ShieldCheck, CheckCircle2, AlertCircle,
  FileUp, Upload, Check, Trash2, ArrowLeft, ArrowRight,
  Info, Loader2, Lock
} from 'lucide-react';

interface Step3SettlementProps {
  data: WizardFormData;
  onChange: (updates: Partial<WizardFormData>) => void;
  onNext: () => void;
  onBack: () => void;
  errors: Record<string, string>;
}

export const Step3Settlement: React.FC<Step3SettlementProps> = ({
  data,
  onChange,
  onNext,
  onBack,
  errors,
}) => {
  const [verifyingBank, setVerifyingBank] = useState(false);
  const [bankError, setBankError] = useState<string | null>(null);
  const [uploadingDocType, setUploadingDocType] = useState<UploadedDocType | null>(null);
  const [docUploadError, setDocUploadError] = useState<string | null>(null);

  const isBankVerified = data.bankAccount.verificationStatus === 'VERIFIED';
  const isBankPending = data.bankAccount.verificationStatus === 'PENNY_DROP_PENDING';
  const isBankLocked = isBankVerified; // Verified fields become read-only

  // File input refs
  const panInputRef = useRef<HTMLInputElement>(null);
  const bankProofInputRef = useRef<HTMLInputElement>(null);
  const gstProofInputRef = useRef<HTMLInputElement>(null);
  const uploadedDocsRef = useRef(data.uploadedDocuments);
  uploadedDocsRef.current = data.uploadedDocuments;

  // Bank form updates
  const handleBankChange = (field: keyof typeof data.bankAccount, val: string) => {
    onChange({
      bankAccount: {
        ...data.bankAccount,
        [field]: val,
      },
    });
  };

  // Verify Bank Account via /api/owner/onboarding/verify-bank
  const handleVerifyBank = async () => {
    setBankError(null);
    const { accountNumber, confirmAccountNumber, ifsc, accountHolderName, bankName } = data.bankAccount;

    if (!accountNumber || !confirmAccountNumber || !ifsc || !accountHolderName) {
      setBankError('Please complete all required bank fields before verifying.');
      return;
    }

    if (accountNumber !== confirmAccountNumber) {
      setBankError('Account number and confirmation account number do not match.');
      return;
    }

    const ifscRegex = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    if (!ifscRegex.test(ifsc.trim().toUpperCase())) {
      setBankError('Invalid IFSC format. Must be 4 letters, 0, and 6 alphanumeric digits.');
      return;
    }

    setVerifyingBank(true);

    try {
      const res = await fetch('/api/owner/onboarding/verify-bank', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountNumber: accountNumber.trim(),
          confirmAccountNumber: confirmAccountNumber.trim(),
          ifsc: ifsc.trim().toUpperCase(),
          accountHolderName: accountHolderName.trim(),
          bankName: bankName?.trim() || undefined,
        }),
      });

      const result = await res.json().catch(() => ({}));

      if (res.ok && result.success) {
        onChange({
          bankAccount: {
            ...data.bankAccount,
            ifsc: ifsc.trim().toUpperCase(),
            accountHolderName: result.accountHolderName || accountHolderName,
            bankName: result.bankName || bankName || 'Bank',
            accountNumberLast4: result.accountNumberLast4 || accountNumber.slice(-4),
            verificationStatus: result.verificationStatus || 'VERIFIED',
            referenceId: result.referenceId,
            verifiedAt: new Date().toISOString(),
          },
        });
      } else {
        setBankError(result.error || 'Bank account verification failed. Please verify with banking records.');
      }
    } catch (err: any) {
      onChange({
        bankAccount: {
          ...data.bankAccount,
          verificationStatus: 'PENNY_DROP_PENDING',
          referenceId: `fallback_${Date.now()}`,
        },
      });
    } finally {
      setVerifyingBank(false);
    }
  };

  // Document Upload handler
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, docType: UploadedDocType) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setDocUploadError(null);
    setUploadingDocType(docType);

    // Validate size (10MB)
    if (file.size > 10 * 1024 * 1024) {
      setDocUploadError('File size exceeds 10MB limit.');
      setUploadingDocType(null);
      return;
    }

    const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimes.includes(file.type)) {
      setDocUploadError('Unsupported file type. Only PDF, JPEG, PNG, and WebP are allowed.');
      setUploadingDocType(null);
      return;
    }

    try {
      // 1. Get signed upload URL
      const signRes = await fetch('/api/owner/onboarding/documents/sign-upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentType: docType,
          fileName: file.name,
          fileSizeBytes: file.size,
          mimeType: file.type,
        }),
      });

      const signData = await signRes.json().catch(() => ({}));
      if (!signRes.ok || !signData.success) {
        throw new Error(signData.error || 'Failed to initialize document upload');
      }

      // 2. Upload file to signed URL
      const putRes = await fetch(signData.signedUrl, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
      });
      if (!putRes.ok) {
        throw new Error(`Storage upload failed (HTTP ${putRes.status}). Please retry.`);
      }

      // 3. Update uploaded documents state
      const newDoc: WizardUploadedDoc = {
        id: signData.documentId,
        documentType: docType,
        fileName: file.name,
        fileSizeBytes: file.size,
        mimeType: file.type,
        storagePath: signData.storagePath,
        status: 'UPLOADED',
        uploadedAt: new Date().toISOString(),
      };

      // Filter out existing document of same type and add new one
      const updatedDocs = uploadedDocsRef.current.filter((d) => d.documentType !== docType);
      const nextDocs = [...updatedDocs, newDoc];
      uploadedDocsRef.current = nextDocs;
      onChange({ uploadedDocuments: nextDocs });
    } catch (err: any) {
      setDocUploadError(err.message || 'Document upload encountered an error. Please retry.');
    } finally {
      setUploadingDocType(null);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveDoc = (docType: UploadedDocType) => {
    const updated = data.uploadedDocuments.filter((d) => d.documentType !== docType);
    onChange({ uploadedDocuments: updated });
  };

  const getDoc = (docType: UploadedDocType) => {
    return data.uploadedDocuments.find((d) => d.documentType === docType);
  };

  return (
    <div className="space-y-6" data-testid="wizard-step-3">
      <div>
        <Typography variant="h3" className="text-text-primary">
          Step 3: Rental Settlement & Bank Verification
        </Typography>
        <Typography variant="body-sm" className="text-text-secondary mt-1">
          Choose how you receive rental payouts and verify your designated Indian bank settlement account.
        </Typography>
      </div>

      <Card padding="lg" className="space-y-6 bg-surface-base border border-border-subtle shadow-sm">
        {/* Settlement Preference */}
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-text-primary">
            Rental Settlement Preference <span className="text-status-error-text">*</span>
          </label>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Direct Collection */}
            <button
              type="button"
              onClick={() => onChange({ requestedPaymentModel: 'OWNER_COLLECTS' })}
              className={`p-4 rounded-xl border text-left transition-all ${
                data.requestedPaymentModel === 'OWNER_COLLECTS'
                  ? 'border-brand-600 bg-brand-50/50 ring-2 ring-brand-500/20 dark:bg-brand-950/30 dark:border-brand-500'
                  : 'border-border-subtle hover:border-border-default bg-surface-lowest'
              }`}
            >
              <div className="flex items-center justify-between pb-1">
                <span className="font-semibold text-sm text-text-primary">
                  Direct Collection (Owner Collects from Renters)
                </span>
                {data.requestedPaymentModel === 'OWNER_COLLECTS' && (
                  <Check className="w-4 h-4 text-brand-600" />
                )}
              </div>
              <p className="text-xs text-text-tertiary">
                Renters pay you directly upon hand-off or according to your own invoice. GoRentls does not hold rental escrow.
              </p>
            </button>

            {/* Platform Escrow Collection */}
            <button
              type="button"
              onClick={() => onChange({ requestedPaymentModel: 'GORENTLS_COLLECTS' })}
              className={`p-4 rounded-xl border text-left transition-all ${
                data.requestedPaymentModel === 'GORENTLS_COLLECTS'
                  ? 'border-brand-600 bg-brand-50/50 ring-2 ring-brand-500/20 dark:bg-brand-950/30 dark:border-brand-500'
                  : 'border-border-subtle hover:border-border-default bg-surface-lowest'
              }`}
            >
              <div className="flex items-center justify-between pb-1">
                <span className="font-semibold text-sm text-text-primary">
                  GoRentls Platform Escrow & Collection
                </span>
                {data.requestedPaymentModel === 'GORENTLS_COLLECTS' && (
                  <Check className="w-4 h-4 text-brand-600" />
                )}
              </div>
              <p className="text-xs text-text-tertiary">
                Renters pay securely online through Razorpay. GoRentls manages booking security deposits and initiates automated bank payouts.
              </p>
            </button>
          </div>

          {/* Notice of prerequisite requirements */}
          {data.requestedPaymentModel === 'GORENTLS_COLLECTS' && (
            <div className="p-3 rounded-lg bg-surface-subtle border border-border-subtle flex items-start gap-2.5 text-xs text-text-secondary">
              <Info className="w-4 h-4 text-brand-600 shrink-0 mt-0.5" />
              <div>
                <strong className="text-text-primary">Prerequisite Requirements:</strong> Platform escrow collection requires a successfully verified Indian bank account, executed collection consent agreement, and active KYC compliance approval.
              </div>
            </div>
          )}
        </div>

        {/* Bank Account Verification Section */}
        <div className="space-y-4 pt-4 border-t border-border-subtle" data-testid="bank-verification-section">
          <div className="flex items-center justify-between pb-2 border-b border-border-subtle">
            <div className="flex items-center gap-2">
              <CreditCard className="w-5 h-5 text-brand-600" />
              <Typography variant="h4" className="text-text-primary">
                Bank Account Verification
              </Typography>
            </div>
            {isBankVerified && (
              <Badge variant="success" size="sm" dot>
                Bank Account Verified
              </Badge>
            )}
            {isBankPending && (
              <Badge variant="warning" size="sm" dot>
                Penny-Drop Pending
              </Badge>
            )}
          </div>

          {isBankVerified && (
            <div className="p-3 bg-status-success-bg/20 border border-status-success-border rounded-lg text-xs text-status-success-text flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Account verified for <strong>{data.bankAccount.accountHolderName}</strong> (ending in{' '}
                <strong>•••• {data.bankAccount.accountNumberLast4}</strong>). Fields locked against tampering.
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input
              id="bank-account-number-input"
              label="Bank Account Number"
              placeholder="e.g. 123456789012"
              value={data.bankAccount.accountNumber}
              disabled={isBankLocked || verifyingBank}
              readOnly={isBankLocked}
              onChange={(e) => handleBankChange('accountNumber', e.target.value.replace(/[^0-9]/g, '').slice(0, 20))}
              error={errors.accountNumber}
              hint={isBankLocked ? 'Verified & Locked' : 'Strict double-entry verification'}
            />

            <Input
              id="confirm-bank-account-number-input"
              label="Confirm Bank Account Number"
              placeholder="Re-enter Account Number"
              value={data.bankAccount.confirmAccountNumber}
              disabled={isBankLocked || verifyingBank}
              readOnly={isBankLocked}
              onChange={(e) => handleBankChange('confirmAccountNumber', e.target.value.replace(/[^0-9]/g, '').slice(0, 20))}
              error={errors.confirmAccountNumber}
              hint="Must match account number exactly"
            />

            <Input
              id="bank-ifsc-input"
              label="IFSC Code"
              placeholder="e.g. HDFC0001234"
              value={data.bankAccount.ifsc}
              disabled={isBankLocked || verifyingBank}
              readOnly={isBankLocked}
              maxLength={11}
              onChange={(e) =>
                handleBankChange('ifsc', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11))
              }
              error={errors.ifsc}
              hint="11-character Indian Financial System Code"
            />

            <Input
              id="account-holder-name-input"
              label="Account Holder Name"
              placeholder="Full Name as in Bank Records"
              value={data.bankAccount.accountHolderName}
              disabled={isBankLocked || verifyingBank}
              readOnly={isBankLocked}
              onChange={(e) => handleBankChange('accountHolderName', e.target.value)}
              error={errors.accountHolderName}
              hint="Must match bank passbook / statement"
            />
          </div>

          {(bankError || errors.bankAccount) && (
            <p className="text-xs text-status-error-text flex items-center gap-1" data-testid="bank-error-message">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {bankError || errors.bankAccount}
            </p>
          )}

          {!isBankLocked && (
            <div className="flex justify-end pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                loading={verifyingBank}
                disabled={
                  verifyingBank ||
                  !data.bankAccount.accountNumber ||
                  !data.bankAccount.confirmAccountNumber ||
                  !data.bankAccount.ifsc ||
                  !data.bankAccount.accountHolderName
                }
                onClick={handleVerifyBank}
                leftIcon={!verifyingBank ? <ShieldCheck className="w-4 h-4 text-brand-600" /> : undefined}
              >
                Verify Bank Account
              </Button>
            </div>
          )}
        </div>

        {/* Document Upload Section */}
        <div className="space-y-4 pt-4 border-t border-border-subtle" data-testid="documents-upload-section">
          <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
            <FileUp className="w-5 h-5 text-brand-600" />
            <Typography variant="h4" className="text-text-primary">
              Compliance Document Uploads
            </Typography>
          </div>
          <Typography variant="body-xs" className="text-text-tertiary">
            Upload clear copies in PDF, JPEG, PNG, or WebP format (max 10MB per file). Documents are encrypted and stored in private storage.
          </Typography>

          {docUploadError && (
            <p className="text-xs text-status-error-text flex items-center gap-1">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {docUploadError}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* 1. PAN Card Proof */}
            <Card padding="sm" className="border border-border-subtle bg-surface-lowest space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">PAN Card Proof *</span>
                {getDoc('PAN_CARD') && (
                  <Badge variant="success" size="xs">
                    Uploaded
                  </Badge>
                )}
              </div>
              {getDoc('PAN_CARD') ? (
                <div className="flex items-center justify-between p-2 rounded bg-surface-subtle text-xs">
                  <span className="truncate max-w-[120px] text-text-secondary">{getDoc('PAN_CARD')?.fileName}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveDoc('PAN_CARD')}
                    className="text-status-error-text p-1 hover:text-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <input
                    ref={panInputRef}
                    type="file"
                    data-testid="pan-card-file-input"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, 'PAN_CARD')}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    fullWidth
                    loading={uploadingDocType === 'PAN_CARD'}
                    onClick={() => panInputRef.current?.click()}
                    leftIcon={<Upload className="w-3.5 h-3.5" />}
                  >
                    Upload PAN Card
                  </Button>
                </>
              )}
            </Card>

            {/* 2. Bank Proof (Cheque / Statement) */}
            <Card padding="sm" className="border border-border-subtle bg-surface-lowest space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-text-primary">Cancelled Cheque / Statement *</span>
                {getDoc('CANCELLED_CHEQUE') && (
                  <Badge variant="success" size="xs">
                    Uploaded
                  </Badge>
                )}
              </div>
              {getDoc('CANCELLED_CHEQUE') ? (
                <div className="flex items-center justify-between p-2 rounded bg-surface-subtle text-xs">
                  <span className="truncate max-w-[120px] text-text-secondary">
                    {getDoc('CANCELLED_CHEQUE')?.fileName}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveDoc('CANCELLED_CHEQUE')}
                    className="text-status-error-text p-1 hover:text-red-700"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <input
                    ref={bankProofInputRef}
                    type="file"
                    data-testid="bank-proof-file-input"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                    onChange={(e) => handleFileUpload(e, 'CANCELLED_CHEQUE')}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    fullWidth
                    loading={uploadingDocType === 'CANCELLED_CHEQUE'}
                    onClick={() => bankProofInputRef.current?.click()}
                    leftIcon={<Upload className="w-3.5 h-3.5" />}
                  >
                    Upload Bank Proof
                  </Button>
                </>
              )}
            </Card>

            {/* 3. GST Certificate (Only if registered) */}
            {data.isGstRegistered === 'YES' && (
              <Card padding="sm" className="border border-border-subtle bg-surface-lowest space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-primary">GST Certificate (REG-06) *</span>
                  {getDoc('GST_CERTIFICATE') && (
                    <Badge variant="success" size="xs">
                      Uploaded
                    </Badge>
                  )}
                </div>
                {getDoc('GST_CERTIFICATE') ? (
                  <div className="flex items-center justify-between p-2 rounded bg-surface-subtle text-xs">
                    <span className="truncate max-w-[120px] text-text-secondary">
                      {getDoc('GST_CERTIFICATE')?.fileName}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDoc('GST_CERTIFICATE')}
                      className="text-status-error-text p-1 hover:text-red-700"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      ref={gstProofInputRef}
                      type="file"
                      data-testid="gst-proof-file-input"
                      accept=".pdf,.jpg,.jpeg,.png,.webp"
                      className="hidden"
                      onChange={(e) => handleFileUpload(e, 'GST_CERTIFICATE')}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      fullWidth
                      loading={uploadingDocType === 'GST_CERTIFICATE'}
                      onClick={() => gstProofInputRef.current?.click()}
                      leftIcon={<Upload className="w-3.5 h-3.5" />}
                    >
                      Upload GST Certificate
                    </Button>
                  </>
                )}
              </Card>
            )}
          </div>
          {errors.documents && (
            <p className="text-xs text-status-error-text">{errors.documents}</p>
          )}
        </div>

        {/* Statutory Consent Agreement Checkbox */}
        <div className="p-4 rounded-xl bg-surface-subtle/40 border border-border-subtle space-y-2">
          <label className="flex items-start gap-3 cursor-pointer" data-testid="consent-checkbox-label">
            <input
              id="consent-agreement-checkbox"
              type="checkbox"
              checked={Boolean(data.collectionConsentAccepted)}
              onChange={(e) => onChange({ collectionConsentAccepted: e.target.checked })}
              className="mt-1 w-4 h-4 text-brand-600 rounded border-border-default focus:ring-brand-500"
            />
            <span className="text-xs text-text-secondary leading-relaxed">
              I agree to the <strong>GoRentls Owner Compliance & Collection Authorization Terms (Version {COMPLIANCE_RULE_VERSION})</strong>, authorizing GoRentls to process compliance verification and handle payouts per selected settlement model. <span className="text-status-error-text">*</span>
            </span>
          </label>
          {errors.collectionConsentAccepted && (
            <p className="text-xs text-status-error-text">{errors.collectionConsentAccepted}</p>
          )}
        </div>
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
          Continue to Review & Submit
        </Button>
      </div>
    </div>
  );
};
