// src/app/(dashboard)/owner/compliance/page.tsx
import { Metadata } from 'next';
import { ComplianceWizard } from './ComplianceWizard';

export const metadata: Metadata = {
  title: 'Owner Compliance Onboarding | GoRentls',
  description: 'Complete Indian statutory tax, identity, and banking compliance verification for equipment rental owners.',
};

export default function OwnerCompliancePage() {
  return <ComplianceWizard />;
}
