// src/app/(dashboard)/owner/onboarding/page.tsx
import { Metadata } from 'next';
import { ComplianceWizard } from '../compliance/ComplianceWizard';

export const metadata: Metadata = {
  title: 'Owner Onboarding | GoRentls',
  description: 'Owner compliance onboarding wizard for equipment rental owners.',
};

export default function OwnerOnboardingPage() {
  return <ComplianceWizard />;
}
