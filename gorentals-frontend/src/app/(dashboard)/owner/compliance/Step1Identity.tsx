// src/app/(dashboard)/owner/compliance/Step1Identity.tsx
import React, { useMemo } from 'react';
import { type WizardFormData } from './types';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Typography } from '@/components/ui/Typography';
import { GST_STATE_CODE_MAP } from '@/lib/compliance/gstin';
import { Building2, Check, ArrowRight, ShieldCheck } from 'lucide-react';

interface Step1IdentityProps {
  data: WizardFormData;
  onChange: (updates: Partial<WizardFormData>) => void;
  onNext: () => void;
  errors: Record<string, string>;
}

const LEGAL_ENTITY_OPTIONS = [
  { value: 'INDIVIDUAL_PROPRIETOR', label: 'Individual / Sole Proprietor' },
  { value: 'PARTNERSHIP', label: 'Partnership Firm' },
  { value: 'LLP', label: 'Limited Liability Partnership (LLP)' },
  { value: 'PRIVATE_LIMITED', label: 'Private Limited Company (Pvt Ltd)' },
  { value: 'PUBLIC_LIMITED', label: 'Public Limited Company' },
  { value: 'HUF', label: 'Hindu Undivided Family (HUF)' },
  { value: 'TRUST_SOCIETY', label: 'Trust / Society' },
  { value: 'OTHER', label: 'Other Commercial Entity' },
];

export const Step1Identity: React.FC<Step1IdentityProps> = ({
  data,
  onChange,
  onNext,
  errors,
}) => {
  // Sort state options by state code
  const stateOptions = useMemo(() => {
    return Object.entries(GST_STATE_CODE_MAP)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([code, meta]) => ({
        value: code,
        label: `${code} - ${meta.name} (${meta.abbr})`,
      }));
  }, []);

  const isPanFormatValid = useMemo(() => {
    if (!data.pan) return false;
    return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(data.pan.trim().toUpperCase());
  }, [data.pan]);

  const handlePanChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    onChange({ pan: val });
  };

  const handlePincodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/[^0-9]/g, '').slice(0, 6);
    onChange({ pincode: val });
  };

  return (
    <div className="space-y-6" data-testid="wizard-step-1">
      <div>
        <Typography variant="h3" className="text-text-primary">
          Step 1: Legal Identity & Registered Address
        </Typography>
        <Typography variant="body-sm" className="text-text-secondary mt-1">
          Provide statutory entity identity details and your registered principal place of business.
        </Typography>
      </div>

      <Card padding="lg" className="space-y-6 bg-surface-base border border-border-subtle shadow-sm">
        {/* Section: Entity Information */}
        <div className="space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
            <Building2 className="w-5 h-5 text-brand-600" />
            <Typography variant="h4" className="text-text-primary">
              Entity Information
            </Typography>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Select
              id="legal-entity-type-select"
              label="Legal Entity Type"
              options={LEGAL_ENTITY_OPTIONS}
              value={data.legalEntityType}
              onChange={(e) => onChange({ legalEntityType: e.target.value as any })}
              error={errors.legalEntityType}
              hint="Select the legal constitutional structure under Indian law"
            />

            <Input
              id="legal-name-input"
              label="Legal Entity Name / PAN Holder Name"
              placeholder="e.g. Acme Travels & Fleet Services Pvt Ltd or Full Name"
              value={data.legalName}
              onChange={(e) => onChange({ legalName: e.target.value })}
              error={errors.legalName}
              hint="Must strictly match the name printed on your PAN card"
            />
          </div>

          {/* PAN Card Input with Real-time formatting */}
          <div className="w-full">
            <div className="relative">
              <Input
                id="pan-input"
                label="Permanent Account Number (PAN)"
                placeholder="ABCDE1234F"
                value={data.pan}
                onChange={handlePanChange}
                maxLength={10}
                error={errors.pan}
                hint="10-character alphanumeric Indian Tax ID (5 letters, 4 digits, 1 letter)"
                rightIcon={
                  isPanFormatValid ? (
                    <span className="flex items-center gap-1 text-xs text-status-success-text font-semibold mr-1">
                      <Check className="w-4 h-4 text-status-success-text" /> Valid PAN
                    </span>
                  ) : null
                }
              />
            </div>
            {data.pan && data.pan.length === 10 && !isPanFormatValid && (
              <p className="text-xs text-status-error-text mt-1">
                Invalid PAN format. Expected pattern: 5 uppercase letters, 4 digits, and 1 uppercase letter.
              </p>
            )}
          </div>
        </div>

        {/* Section: Registered Principal Address */}
        <div className="space-y-4 pt-4 border-t border-border-subtle">
          <div className="flex items-center gap-2 pb-2 border-b border-border-subtle">
            <ShieldCheck className="w-5 h-5 text-brand-600" />
            <Typography variant="h4" className="text-text-primary">
              Registered Principal Address
            </Typography>
          </div>

          <div className="space-y-4">
            <Input
              id="address-line1-input"
              label="Address Line 1"
              placeholder="Building / Flat No, Street Name, Commercial Complex"
              value={data.addressLine1}
              onChange={(e) => onChange({ addressLine1: e.target.value })}
              error={errors.addressLine1}
            />

            <Input
              id="address-line2-input"
              label="Address Line 2 (Optional)"
              placeholder="Area, Landmark, Colony"
              value={data.addressLine2 || ''}
              onChange={(e) => onChange({ addressLine2: e.target.value })}
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                id="city-input"
                label="City / Town"
                placeholder="e.g. Hyderabad, Bengaluru"
                value={data.city}
                onChange={(e) => onChange({ city: e.target.value })}
                error={errors.city}
              />

              <Select
                id="state-code-select"
                label="State / Union Territory"
                options={stateOptions}
                value={data.stateCode}
                onChange={(e) => onChange({ stateCode: e.target.value })}
                error={errors.stateCode}
                hint="2-digit Indian GST State Jurisdiction Code"
              />

              <Input
                id="pincode-input"
                label="Postal PIN Code"
                placeholder="6-digit PIN code"
                value={data.pincode}
                onChange={handlePincodeChange}
                maxLength={6}
                error={errors.pincode}
              />
            </div>
          </div>
        </div>
      </Card>

      {/* Navigation Buttons */}
      <div className="flex items-center justify-end pt-4">
        <Button
          type="button"
          onClick={onNext}
          rightIcon={<ArrowRight className="w-4 h-4" />}
          className="px-6 py-2.5"
        >
          Continue to GST Details
        </Button>
      </div>
    </div>
  );
};
