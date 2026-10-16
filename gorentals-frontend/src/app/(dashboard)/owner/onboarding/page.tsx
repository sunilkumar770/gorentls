// src/app/(dashboard)/owner/onboarding/page.tsx
// Redirect legacy onboarding page to unified KYC wizard
import { redirect } from 'next/navigation';

export default function OwnerOnboardingPage() {
  redirect('/dashboard/kyc');
}
