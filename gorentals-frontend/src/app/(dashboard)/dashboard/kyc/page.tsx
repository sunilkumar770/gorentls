// src/app/(dashboard)/dashboard/kyc/page.tsx - Canonical Owner KYC Verification Route
export const dynamic = 'force-dynamic';
export const revalidate = 0;

import OwnerKYCPage from '@/app/(dashboard)/owner/kyc/page';

export default function DashboardKYCPage() {
  return <OwnerKYCPage />;
}
