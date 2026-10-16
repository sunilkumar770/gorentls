// src/app/(dashboard)/owner/compliance/page.tsx
// Permanent redirect of legacy compliance page to unified KYC wizard
import { redirect } from 'next/navigation';

export default function OwnerCompliancePage() {
  redirect('/dashboard/kyc');
}
